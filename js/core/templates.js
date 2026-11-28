/* Marketing Cloud - MC.templates: email layouts, landing-page templates, locales and test-send checks (docs/GAPS-PLAN.md Phase 5,
   lane L; D9). Everything here is computed from the message and the workspace; nothing is invented.
   - Layouts: a message picks one email layout (header, picture, body, button, footer). The header and the legal footer are
     locked by the brand: they cannot be hidden. The footer's address and legal line come from Settings (real) or the sample.
   - Locales: a message lists the languages it ships in (message.locales); each block holds its translation in block.i18n.
     Translation is drafted by Claude when connected; otherwise the language reads "needs translation" and is written by hand.
   - Test sends: the spam-risk check (rules), the link check (MC.links) and the email HTML and plain text a test would send.
   State changes are logged catalog actions defined below (message/setLayout, message/setLocale, block/setTranslation); the
   message gets layout, hide, locales; the block gets i18n. The world.content slice is already part of the replay digest. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var T = MC.templates = MC.templates || {};
  var assign = Object.assign;

  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function K() { return MC.content; }
  function CP() { return MC.copy || {}; }
  function esc(s) { return str(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function words(s) { var m = str(s).trim().match(/\S+/g); return m ? m.length : 0; }

  /* ======================= email layouts ======================= */
  // hero: how the picture sits ('full' edge to edge, 'inset' inside the margins, 'none' no picture).
  T.LAYOUTS = [
    { id: 'classic', label: 'Classic', note: 'Logo on top, a full-width picture, then your words.', hero: 'full', align: 'center', width: 600 },
    { id: 'editorial', label: 'Editorial', note: 'Words first, with a smaller picture inside the margins.', hero: 'inset', align: 'left', width: 600 },
    { id: 'plain', label: 'Plain', note: 'No picture, only the message. Often reads as more personal.', hero: 'none', align: 'left', width: 560 }
  ];
  T.DEFAULT_LAYOUT = 'classic';
  // The pieces every layout has. Locked ones come from the brand and Settings and cannot be hidden.
  T.MODULES = [
    { id: 'header', label: 'Header with logo', locked: true, note: 'Set by your brand.' },
    { id: 'hero', label: 'Picture', locked: false, note: 'The image block of the message.' },
    { id: 'body', label: 'Headline, words and button', locked: true, note: 'The message itself.' },
    { id: 'footer', label: 'Legal footer', locked: true, note: 'Your address and unsubscribe link, from Settings.' }
  ];
  T.layout = function (id) { for (var i = 0; i < T.LAYOUTS.length; i++) if (T.LAYOUTS[i].id === id) return T.LAYOUTS[i]; return null; };
  // layoutSpec(world, message) -> the layout with the message's choices applied: { id, label, hero, align, width, hide: [] }
  T.layoutSpec = function (w, m) {
    var l = T.layout(m && m.layout) || T.layout(T.DEFAULT_LAYOUT), hide = (m && Array.isArray(m.hide)) ? m.hide.filter(function (x) { return x === 'hero'; }) : [];
    return { id: l.id, label: l.label, note: l.note, hero: hide.indexOf('hero') >= 0 ? 'none' : l.hero, align: l.align, width: l.width, hide: hide, chosen: !!(m && m.layout) };
  };

  /* ---------------- the footer: address and legal line from Settings ---------------- */
  T.SAMPLE_FOOTER = { legal: 'Fernway Outfitters. You are receiving this because you bought from us or signed up.', address: '200 Fern Street, Portland, OR 97201' };
  var cache = {};   // workspace id -> { legal, address, seedList, at } (real workspaces only)
  function wsId(w) { return w && w.meta && w.meta.real && w.meta.real.workspaceId || null; }
  // footer(world) -> { legal, address, source: 'sample'|'settings'|'missing', missing: [] }
  T.footer = function (w) {
    var id = wsId(w);
    if (!id) return { legal: T.SAMPLE_FOOTER.legal, address: T.SAMPLE_FOOTER.address, source: 'sample', missing: [] };
    var c = cache[id] || {}, miss = [];
    if (!str(c.address).trim()) miss.push('address');
    if (!str(c.legal).trim()) miss.push('legal');
    return { legal: str(c.legal), address: str(c.address), source: miss.length === 2 ? 'missing' : 'settings', missing: miss, loaded: !!cache[id] };
  };
  // The workspace's test addresses. Sample: none (nothing is sent). Real: the seed list saved in Settings.
  T.testAddresses = function (w) { var id = wsId(w); return id && cache[id] ? (cache[id].seedList || []).slice() : []; };
  // Reads the footer and the test addresses from the backend (real workspaces). Resolves the same shape as footer().
  T.loadSettings = function (w) {
    var id = wsId(w);
    if (!id || !MC.api || !MC.api.request) return Promise.resolve(T.footer(w));
    return MC.api.request('GET', '/api/workspace', { workspace: id }).then(function (r) {
      var s = r && r.ok && r.data ? (r.data.settings || r.data) : null;
      if (s) cache[id] = { legal: str(s.legalFooter), address: str(s.postalAddress), seedList: Array.isArray(s.seedList) ? s.seedList.filter(function (x) { return typeof x === 'string'; }) : [], at: Date.now() };
      return T.footer(w);
    }, function () { return T.footer(w); });
  };
  T._setSettings = function (w, s) { var id = wsId(w); if (id) cache[id] = s; };   // tests only

  /* ======================= landing-page templates ======================= */
  // Templates are starting points for a landing page (blocks the page editor already understands). Using one dispatches landing/create.
  T.PAGE_TEMPLATES = [
    { id: 'launch', label: 'Product launch', note: 'A hero, the products and a few questions.', title: 'New arrival',
      blocks: [{ type: 'hero', headline: 'Meet the new season', sub: 'What it is, who it is for, and why it is worth the pack space.', cta: { label: 'Shop now', href: '' } },
        { type: 'products', title: 'Start here', items: [{ productId: '', name: 'Featured product', price: 0, href: '' }] },
        { type: 'faq', title: 'Good to know', items: [{ q: 'When does it ship?', a: 'Orders ship within two business days.' }] },
        { type: 'signoff', text: 'From the crew.' }] },
    { id: 'sale', label: 'Offer or sale', note: 'A hero, the offer with its end date, and the products.', title: 'Seasonal offer',
      blocks: [{ type: 'hero', headline: 'Our seasonal offer', sub: 'One clear offer and when it ends.', cta: { label: 'Shop the offer', href: '' } },
        { type: 'offer', text: 'Write the offer in one sentence.', code: '', ends: '' },
        { type: 'products', title: 'Included in the offer', items: [{ productId: '', name: 'Featured product', price: 0, href: '' }] }] },
    { id: 'guide', label: 'Guide or answers', note: 'A hero followed by the questions people ask most.', title: 'Buying guide',
      blocks: [{ type: 'hero', headline: 'How to choose', sub: 'A short guide in plain words.', cta: { label: 'See the range', href: '' } },
        { type: 'faq', title: 'Questions we hear most', items: [{ q: 'How do I pick a size?', a: 'Write the answer here.' }, { q: 'What does it cost?', a: 'Write the answer here.' }] },
        { type: 'signoff', text: 'Questions? Reply to any of our emails.' }] }
  ];
  T.pageTemplate = function (id) { for (var i = 0; i < T.PAGE_TEMPLATES.length; i++) if (T.PAGE_TEMPLATES[i].id === id) return T.PAGE_TEMPLATES[i]; return null; };
  // The landing/create payload for a template (the page editor still decides when it can be published).
  T.pagePayload = function (id, title) {
    var t = T.pageTemplate(id);
    if (!t) return null;
    return { page: { title: str(title).trim() || t.title, blocks: JSON.parse(JSON.stringify(t.blocks)) } };
  };

  /* ======================= locales ======================= */
  T.LOCALES = [
    { id: 'es-US', label: 'Spanish (US)' }, { id: 'fr-CA', label: 'French (Canada)' }, { id: 'de-DE', label: 'German' },
    { id: 'pt-BR', label: 'Portuguese (Brazil)' }, { id: 'ja-JP', label: 'Japanese' }
  ];
  T.localeLabel = function (id) { if (id === 'en-US') return 'English (US)'; for (var i = 0; i < T.LOCALES.length; i++) if (T.LOCALES[i].id === id) return T.LOCALES[i].label; return id; };
  T.localeKnown = function (id) { return T.LOCALES.some(function (l) { return l.id === id; }); };
  // The languages a message ships in, besides English: the registry on the message (and any language a block already has).
  T.localesOf = function (w, messageId) {
    var m = K().message(w, messageId), out = [];
    if (!m) return out;
    Object.keys(m.locales || {}).sort().forEach(function (l) { out.push(l); });
    return out;
  };
  // Pieces of text a translator writes: every block a message uses (any channel), per field.
  T.units = function (w, m) {
    var out = [];
    K().blockIdsOf(m).forEach(function (id) {
      var b = K().block(w, id);
      if (!b || b.kind === 'product') return;
      if (typeof b.value === 'string') out.push({ blockId: id, kind: b.kind, field: 'value', from: b.value });
      else if (b.kind === 'offer') { out.push({ blockId: id, kind: b.kind, field: 'text', from: str(b.value.text) }); if (str(b.value.short)) out.push({ blockId: id, kind: b.kind, field: 'short', from: str(b.value.short) }); }
      else if (b.kind === 'image' && str(b.value.alt)) out.push({ blockId: id, kind: b.kind, field: 'alt', from: str(b.value.alt) });
    });
    return out;
  };
  // The value a block has in a locale: the translation if there is one, else null.
  T.translationOf = function (b, locale) { return b && b.i18n && b.i18n[locale] !== undefined ? b.i18n[locale] : null; };
  function unitText(b, locale, field) {
    var t = T.translationOf(b, locale);
    if (t === null) return '';
    return field === 'value' ? str(t) : (isObj(t) ? str(t[field]) : '');
  }
  // localeStatus(world, messageId, locale) -> { locale, label, total, done, missing: [unit], state, reviewer, reviewed, flagged }
  // state: 'needs_translation' (nothing yet) | 'partial' | 'translated' | 'in_review' | 'reviewed'
  T.localeStatus = function (w, messageId, locale) {
    var m = K().message(w, messageId), reg = (m && m.locales && m.locales[locale]) || {}, units = m ? T.units(w, m) : [], missing = [], done = 0;
    units.forEach(function (u) { if (unitText(K().block(w, u.blockId), locale, u.field).trim()) done++; else missing.push(u); });
    var state = done === 0 ? 'needs_translation' : (missing.length ? 'partial' : 'translated');
    if (state === 'translated' && reg.reviewer) state = reg.reviewed ? 'reviewed' : 'in_review';
    return { locale: locale, label: T.localeLabel(locale), total: units.length, done: done, missing: missing, state: state, reviewer: reg.reviewer || null, reviewed: !!reg.reviewed, flagged: !!reg.reviewer && !reg.reviewed };
  };
  T.STATE_LABEL = { needs_translation: 'Needs translation', partial: 'Partly translated', translated: 'Translated', in_review: 'With a reviewer', reviewed: 'Reviewed' };
  // The value of a block after the translator's text for each field is applied.
  T.valueWith = function (b, texts) {
    if (typeof b.value === 'string') return str(texts.value);
    var v = JSON.parse(JSON.stringify(b.value));
    Object.keys(texts).forEach(function (f) { if (f !== 'value') v[f] = str(texts[f]); });
    return v;
  };
  var TOKEN_RE = /\{[a-z_]+(?:\|[^{}]*)?\}/g;
  function tokenSet(s) { return (str(s).match(TOKEN_RE) || []).map(function (t) { return t.replace(/\|[^{}]*\}/, '}'); }).sort().join(','); }
  // A translation must keep the merge tokens of the original, or people would see them broken.
  T.tokensKept = function (from, to) { return tokenSet(from) === tokenSet(to); };

  // draftTranslation(world, messageId, locale) -> Promise<{ source: 'claude'|'none', items: [{ blockId, kind, field, from, to }] }>
  // Claude writes the drafts when connected. Without it nothing is made up: every item has an empty `to` to write by hand.
  T.draftTranslation = function (w, messageId, locale) {
    var m = K().message(w, messageId), units = m ? T.units(w, m) : [];
    var items = units.map(function (u) { return { blockId: u.blockId, kind: u.kind, field: u.field, from: u.from, to: unitText(K().block(w, u.blockId), locale, u.field) }; });
    var todo = items.filter(function (x) { return !x.to; });
    var ask = MC.ai && MC.ai.tasks && MC.ai.tasks._ask;
    if (!todo.length || !ask || !(MC.ai.isOn && MC.ai.isOn())) return Promise.resolve({ source: 'none', items: items });
    var schema = { type: 'object', additionalProperties: false, required: ['items'], properties: { items: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['n', 'text'], properties: { n: { type: 'number' }, text: { type: 'string' } } } } } };
    var instructions = 'Translate the numbered pieces of marketing copy from English into ' + T.localeLabel(locale) + ' (' + locale + '). Keep the brand voice and meaning, keep every {merge_token} exactly as written, ' +
      'and do not add claims. Return each piece under its number n.\n' + todo.map(function (x, i) { return (i + 1) + '. ' + x.from; }).join('\n');
    return ask(instructions, {}, schema, function (data) {
      var got = {};
      (data.items || []).forEach(function (x) { if (typeof x.text === 'string' && x.text.trim()) got[Math.round(x.n)] = x.text.trim(); });
      var ok = 0;
      todo.forEach(function (x, i) { var t = got[i + 1]; if (t && T.tokensKept(x.from, t)) { x.to = t; ok++; } });
      return ok ? true : null;
    }, { noWorld: true }).then(function (r) { return { source: r ? 'claude' : 'none', items: items }; });
  };

  /* ======================= actions (all logged) ======================= */
  function cslice(world) { return world.content || (world.content = K().empty()); }
  function put(world, slice, ent) {
    var c = cslice(world), s = c[slice], byId = assign({}, s.byId);
    byId[ent.id] = ent;
    var o = {}; o[slice] = { byId: byId, order: s.order.indexOf(ent.id) < 0 ? s.order.concat([ent.id]) : s.order };
    world.content = assign({}, c, o);
  }
  function actor(ctx) { return ctx.user ? (ctx.by || 'user') : ctx.origin; }
  function roleErr(ctx, perm, what) {
    var C = MC.catalog;
    if (!ctx.user || !C.can || C.can(ctx.by, perm)) return null;
    var x = C.persona && C.persona(ctx.by);
    return (x ? x.role + 's' : 'This role') + ' can’t ' + what + '.';
  }
  function mname(world, id) { var m = K().message(world, id); return m ? '“' + m.name + '”' : 'a message'; }
  function msgEdit(m, ctx, patch, entry) {
    var nm = assign({}, m, { review: ctx.agent ? 'in_review' : 'draft' }, patch, { ver: (m.ver || 0) + 1, updatedBy: ctx.origin, updatedTick: ctx.tick });
    nm.history = (m.history || []).concat([assign({ ver: nm.ver, by: actor(ctx), tick: ctx.tick }, entry)]).slice(-30);
    return nm;
  }
  function note(n) { return typeof n === 'string' && n.trim() ? n.trim().slice(0, 240) : null; }
  function def(type, d) { if (MC.catalog && MC.catalog.define && !MC.catalog.get(type)) MC.catalog.define(type, d); }

  if (MC.catalog && MC.catalog.define) {
    // message/setLayout {id, layout, hide?}: the email layout and which unlocked pieces are hidden.
    def('message/setLayout', {
      by: ['user', 'agent:*'],
      label: 'Choose an email layout',
      entity: function (p) { return { kind: 'message', id: p.id }; },
      validate: function (world, p, ctx) {
        var m = K().message(world, p.id);
        if (!m) return 'That message no longer exists.';
        var e = roleErr(ctx, 'copy', 'change layouts'); if (e) return e;
        if (!T.layout(p.layout)) return 'Pick one of the layouts.';
        if (p.hide !== undefined) {
          if (!Array.isArray(p.hide)) return 'Hidden pieces must be a list.';
          for (var i = 0; i < p.hide.length; i++) {
            var mod = T.MODULES.filter(function (x) { return x.id === p.hide[i]; })[0];
            if (!mod) return 'Unknown piece ' + p.hide[i] + '.';
            if (mod.locked) return 'The ' + mod.label.toLowerCase() + ' is locked by your brand and stays in every email.';
          }
        }
        var hide = p.hide === undefined ? (m.hide || []) : p.hide;
        if ((m.layout || T.DEFAULT_LAYOUT) === p.layout && JSON.stringify(hide) === JSON.stringify(m.hide || [])) return 'That layout is already chosen.';
        return null;
      },
      reduce: function (world, p, ctx) {
        var m = K().message(world, p.id), hide = p.hide === undefined ? (m.hide || []) : p.hide.slice();
        put(world, 'messages', msgEdit(m, ctx, { layout: p.layout, hide: hide }, { kind: 'layout', layout: p.layout, hide: hide.slice(), note: note(p.note) }));
      },
      inverse: function (world, p) { var m = K().message(world, p.id); return m ? [{ type: 'message/setLayout', payload: { id: p.id, layout: m.layout || T.DEFAULT_LAYOUT, hide: (m.hide || []).slice() } }] : []; },
      describe: function (world, p) { var l = T.layout(p.layout); return 'You chose the ' + (l ? l.label : '') + ' layout for ' + mname(world, p.id); }
    });

    // message/setLocale {id, locale, op: 'add'|'remove'|'flag'|'review'|'unflag', reviewer?}: the languages a message ships in.
    def('message/setLocale', {
      by: ['user', 'agent:*'],
      label: 'Change a language',
      entity: function (p) { return { kind: 'message', id: p.id }; },
      validate: function (world, p, ctx) {
        var m = K().message(world, p.id);
        if (!m) return 'That message no longer exists.';
        var e = roleErr(ctx, 'copy', 'change languages'); if (e) return e;
        if (['add', 'remove', 'flag', 'unflag', 'review'].indexOf(p.op) < 0) return 'Unknown change.';
        if (!T.localeKnown(p.locale)) return 'Pick one of the listed languages.';
        var has = !!(m.locales && m.locales[p.locale]);
        if (p.op === 'add') return has ? 'That language is already on the message.' : null;
        if (!has) return 'Add the language first.';
        if (p.op === 'flag') {
          if (typeof p.reviewer !== 'string' || !p.reviewer.trim() || p.reviewer.length > 60) return 'Name who reviews this language.';
        }
        if (p.op === 'review' && !m.locales[p.locale].reviewer) return 'Flag a reviewer first.';
        if (p.op === 'review' && ctx.user && MC.catalog.can && !MC.catalog.can(ctx.by, 'copy')) return 'Only someone who approves content can mark a language reviewed.';
        return null;
      },
      reduce: function (world, p, ctx) {
        var m = K().message(world, p.id), loc = assign({}, m.locales || {}), cur = assign({}, loc[p.locale] || {});
        if (p.op === 'add') loc[p.locale] = { addedBy: actor(ctx), addedTick: ctx.tick };
        else if (p.op === 'remove') delete loc[p.locale];
        else if (p.op === 'flag') { cur.reviewer = p.reviewer.trim(); cur.reviewed = false; loc[p.locale] = cur; }
        else if (p.op === 'unflag') { delete cur.reviewer; delete cur.reviewed; loc[p.locale] = cur; }
        else { cur.reviewed = true; cur.reviewedBy = actor(ctx); cur.reviewedTick = ctx.tick; loc[p.locale] = cur; }
        put(world, 'messages', msgEdit(m, ctx, { locales: loc }, { kind: 'locale', locale: p.locale, op: p.op, reviewer: p.reviewer ? p.reviewer.trim() : undefined, note: note(p.note) }));
      },
      inverse: function (world, p) {
        var m = K().message(world, p.id), cur = m && m.locales && m.locales[p.locale];
        if (!m) return [];
        if (p.op === 'add') return [{ type: 'message/setLocale', payload: { id: p.id, locale: p.locale, op: 'remove' } }];
        if (p.op === 'remove') return cur ? [{ type: 'message/setLocale', payload: { id: p.id, locale: p.locale, op: 'add' } }].concat(cur.reviewer ? [{ type: 'message/setLocale', payload: { id: p.id, locale: p.locale, op: 'flag', reviewer: cur.reviewer } }] : []) : [];
        if (p.op === 'flag') return cur && cur.reviewer ? [{ type: 'message/setLocale', payload: { id: p.id, locale: p.locale, op: 'flag', reviewer: cur.reviewer } }] : [{ type: 'message/setLocale', payload: { id: p.id, locale: p.locale, op: 'unflag' } }];
        return [];
      },
      describe: function (world, p) {
        var l = T.localeLabel(p.locale), n = mname(world, p.id);
        return p.op === 'add' ? 'You added ' + l + ' to ' + n : p.op === 'remove' ? 'You removed ' + l + ' from ' + n : p.op === 'flag' ? 'You asked ' + (p.reviewer || 'a reviewer') + ' to review the ' + l + ' version of ' + n
          : p.op === 'unflag' ? 'You took the reviewer off the ' + l + ' version of ' + n : 'You marked the ' + l + ' version of ' + n + ' reviewed';
      }
    });

    // block/setTranslation {id, locale, value|null}: a block's text in another language (null removes it). Does not change the English text.
    def('block/setTranslation', {
      by: ['user', 'agent:*'],
      label: 'Translate a block',
      entity: function (p) { return { kind: 'block', id: p.id }; },
      validate: function (world, p, ctx) {
        var b = K().block(world, p.id);
        if (!b) return 'That block no longer exists.';
        var e = roleErr(ctx, 'copy', 'translate content'); if (e) return e;
        if (!T.localeKnown(p.locale)) return 'Pick one of the listed languages.';
        if (p.value === null) return b.i18n && b.i18n[p.locale] !== undefined ? null : 'There is no translation to remove.';
        e = K().valueError(b.kind, p.value);
        if (e) return e;
        if (b.kind !== 'product' && typeof b.value === 'string' && !T.tokensKept(b.value, p.value)) return 'Keep the merge tokens exactly as in the English text (for example {first_name}).';
        if (isObj(b.value) && isObj(p.value)) {
          var f = ['text', 'short'].filter(function (k) { return str(b.value[k]) && !T.tokensKept(b.value[k], p.value[k]); })[0];
          if (f) return 'Keep the merge tokens exactly as in the English text.';
        }
        return null;
      },
      reduce: function (world, p, ctx) {
        var b = K().block(world, p.id), i18n = assign({}, b.i18n || {});
        if (p.value === null) delete i18n[p.locale]; else i18n[p.locale] = JSON.parse(JSON.stringify(p.value));
        var nb = assign({}, b, { i18n: i18n, updatedBy: ctx.origin, updatedTick: ctx.tick });
        if (!Object.keys(i18n).length) delete nb.i18n;
        put(world, 'blocks', nb);
        // messages that use it show the new language right away; their version moves so published copies show "newer version"
        K().messagesUsing(world, p.id).forEach(function (m) {
          if (!(m.locales && m.locales[p.locale])) return;
          put(world, 'messages', msgEdit(m, ctx, {}, { kind: 'translation', locale: p.locale, blockId: p.id, note: note(p.note) }));
        });
      },
      inverse: function (world, p) {
        var b = K().block(world, p.id);
        return b ? [{ type: 'block/setTranslation', payload: { id: p.id, locale: p.locale, value: b.i18n && b.i18n[p.locale] !== undefined ? JSON.parse(JSON.stringify(b.i18n[p.locale])) : null } }] : [];
      },
      describe: function (world, p) { var b = K().block(world, p.id); return 'You ' + (p.value === null ? 'removed' : 'wrote') + ' the ' + T.localeLabel(p.locale) + ' text of ' + (b ? '“' + str(K().textOf(b)).slice(0, 40) + '”' : 'a block'); }
    });
    if (MC.catalog.UNDO_TABLE) {
      MC.catalog.UNDO_TABLE['message/setLayout'] = ['content', 'restores the previous layout'];
      MC.catalog.UNDO_TABLE['message/setLocale'] = ['content', 'restores the previous languages'];
      MC.catalog.UNDO_TABLE['block/setTranslation'] = ['content', 'restores the previous translation'];
    }
  }

  /* ======================= test sends: spam risk, link check, the email itself ======================= */
  var SPAM_WORDS = ['100% free', 'free money', 'cash bonus', 'make money', 'earn $', 'winner', 'you have won', 'congratulations', 'risk-free', 'no obligation', 'click here', 'buy now', 'order now',
    'act now', 'limited time only', 'once in a lifetime', 'no cost', 'double your', 'this isn’t spam', 'urgent'];
  T.SPAM_WORDS = SPAM_WORDS.slice();
  function shout(s) {
    var m = str(s).match(/\b[A-Z]{4,}\b/g) || [];
    return m.filter(function (x) { return ['SMS', 'STOP', 'HELP', 'USA', 'HTML', 'FREE'].indexOf(x) < 0 && x !== 'STOP'; });
  }
  // spamCheck(model) -> { channel, risk: 'low'|'medium'|'high', score, summary, items: [{ id, status: 'pass'|'warn'|'fail', title, detail, fix }] }
  // `model` is a MC.preview model (text with the chosen person filled in). Rules only: nothing is sent anywhere.
  T.spamCheck = function (m) {
    var ch = m.base || m.channel, items = [], tx = m.text || {};
    function txt(k) { return tx[k] ? tx[k].text : ''; }
    function add(id, status, title, detail, fix) { items.push({ id: id, status: status, title: title, detail: detail, fix: fix || null }); }
    var main = ch === 'sms' ? txt('sms') : [txt('headline'), txt('body')].join(' ');
    var subj = ch === 'sms' ? '' : txt('subject');
    // all caps
    var caps = shout(subj + ' ' + main), subjAll = subj.length > 8 && subj === subj.toUpperCase() && /[A-Z]/.test(subj);
    if (subjAll) add('caps', 'fail', 'The subject is in capital letters', 'Subjects in all capitals are a classic spam signal.', 'Write the subject in sentence case.');
    else if (caps.length >= 2) add('caps', 'warn', 'Words in capital letters', 'Capitals read as shouting: ' + caps.slice(0, 4).join(', ') + '.', 'Use sentence case; let the offer speak for itself.');
    else add('caps', 'pass', 'No shouting in capital letters', 'No run of capitalised words.');
    // spammy words and punctuation
    var all = (subj + ' ' + main + ' ' + txt('preheader')).toLowerCase(), hits = SPAM_WORDS.filter(function (x) { return all.indexOf(x) >= 0; });
    var bangs = (subj.match(/!/g) || []).length, bangsAll = (all.match(/!/g) || []).length;
    if (hits.length) add('words', hits.length > 1 ? 'fail' : 'warn', 'Words that filters watch for', 'Found: ' + hits.slice(0, 4).join(', ') + '.', 'Say what the offer is instead: the price, the product, the date.');
    else add('words', 'pass', 'No spammy phrases', 'None of ' + SPAM_WORDS.length + ' phrases that filters watch for.');
    if (bangs > 1 || bangsAll > 3) add('bangs', 'warn', 'Lots of exclamation marks', plural(bangsAll, 'exclamation mark') + ' in the message.', 'Keep at most one.');
    else add('bangs', 'pass', 'Punctuation is calm', 'At most one exclamation mark in the subject.');
    if (ch === 'email') {
      var wc = words(txt('body')), hasPic = !!m.image && !(m.layoutSpec && m.layoutSpec.hero === 'none');
      if (hasPic && wc < 25) add('ratio', 'warn', 'Mostly picture, little text', 'A picture and only ' + plural(wc, 'word') + '. Filters distrust emails that are mostly an image, and many people see it with images off.', 'Write at least a few sentences next to the picture.');
      else add('ratio', 'pass', 'Enough words next to the picture', hasPic ? 'A picture and ' + plural(wc, 'word') + '.' : 'No picture, ' + plural(wc, 'word') + '.');
      var plain = T.emailText(m);
      if (plain.trim().length < 20) add('plain', 'fail', 'No plain-text version', 'The plain-text part would be empty. Email without one is more likely to be filtered.', 'Write the body of the message.');
      else add('plain', 'pass', 'Plain-text version included', 'Made from the same words (' + plural(words(plain), 'word') + ').');
      if (!(m.footer && m.footer.unsubscribe)) add('unsub', 'fail', 'No unsubscribe link', 'Email without one is blocked by mailbox providers and breaks consent rules.', 'Add the unsubscribe link to the footer.');
      else add('unsub', 'pass', 'Unsubscribe link in the footer', 'People can opt out in one click.');
      var f = m.footerInfo;
      if (f && f.source !== 'sample' && f.missing && f.missing.indexOf('address') >= 0) add('address', 'fail', 'No postal address in the footer', 'Marketing email needs a real postal address in the footer.', 'Add your postal address in Settings.');
      else if (f) add('address', 'pass', 'Postal address in the footer', f.address || 'From Settings.');
      if (hasPic && m.image && !m.image.alt) add('alt', 'warn', 'The picture has no alt text', 'With images off people see a blank box, which filters also notice.', 'Write the alt text on the image block.');
    } else if (ch === 'sms') {
      if (!(m.sms && m.sms.stop)) add('stop', 'fail', 'No opt-out line', 'Marketing texts must say how to stop them.', 'Add “Reply STOP to opt out.”');
      else add('stop', 'pass', 'Opt-out line included', 'Reply STOP is in the text.');
    }
    var score = items.reduce(function (a, x) { return a + (x.status === 'fail' ? 25 : (x.status === 'warn' ? 10 : 0)); }, 0);
    score = Math.min(100, score);
    var risk = score >= 40 ? 'high' : (score >= 15 ? 'medium' : 'low');
    var bad = items.filter(function (x) { return x.status !== 'pass'; });
    return { channel: ch, risk: risk, score: score, items: items, issues: bad,
      summary: risk === 'low' ? 'Low spam risk. Nothing here is likely to trip a filter.' : (risk === 'medium' ? 'Medium spam risk: ' + bad[0].title.toLowerCase() + '.' : 'High spam risk: ' + bad[0].title.toLowerCase() + '.') };
  };
  function plural(n, a) { return n + ' ' + (n === 1 ? a : a + 's'); }

  // linkCheck(world, model) -> { ok, rows: [{ id, label, ok, note }], summary }. Uses MC.links; nothing is fetched.
  T.linkCheck = function (w, m) {
    var L = MC.links, rows = [], raw = str(m.link && m.link.raw);
    function add(id, label, ok, note) { rows.push({ id: id, label: label, ok: ok, note: note }); }
    if (!L || !L.destination) return { ok: true, rows: [], summary: 'Links are checked once they are in a Goal.' };
    var needs = (m.base === 'email' || m.base === 'sms' || m.base === 'web' || m.base === 'social');
    if (!raw) {
      if (needs) add('address', 'This message has a link', false, 'There is no link, so there is nowhere to send people.');
      return { ok: rows.length === 0, rows: rows, summary: rows.length ? 'The message has no link.' : 'No link to check.' };
    }
    var v = m.variant || { id: 'preview', name: 'Preview', channel: m.base, campaignId: m.campaignId || null, messageId: m.messageId || null, fields: { link: raw } };
    var d = L.destination(w, v);
    var dom = L.domain ? L.domain(w) : null, real = !!(w && w.meta && w.meta.real);
    var okAddr = !!d.parsed && (d.kind === 'page' || (dom && d.parsed.host === dom));
    var note = !d.parsed ? 'This is not a web address.' : (real && !dom ? 'Add your store address in Links so links go to your shop.' : (d.kind === 'page' ? 'On one of your pages.' : (okAddr ? 'On your store address (' + dom + ').' : 'This goes to ' + d.parsed.host + ', not your store' + (dom ? ' (' + dom + ')' : '') + '.')));
    add('address', 'Goes to your store or a page', okAddr, note);
    if (d.kind === 'page') { var pub = !!(d.page && d.page.published); add('page', 'Lands on a published page', pub, pub ? 'The page “' + d.page.title + '” is published.' : (d.page ? 'The page “' + d.page.title + '” is still a draft.' : 'There is no such page.')); }
    if (m.campaignId || m.variant) { var url = L.tagged(w, v), tagged = !!url && L.hasUtm(url); add('utm', 'Tracking tags', tagged, tagged ? 'Source, medium and campaign are set.' : 'Missing utm_source, utm_medium or utm_campaign.'); }
    else add('utm', 'Tracking tags', true, 'Added when this goes into a Goal’s campaign.');
    var label = str(m.text && m.text.cta ? m.text.cta.text : '').trim().toLowerCase();
    if (m.base === 'email' || m.base === 'web') add('text', 'Button says where it goes', !!label && label !== 'click here' && label !== 'here', label ? (label === 'click here' || label === 'here' ? '“' + label + '” does not say where it goes.' : '“' + label + '”.') : 'The button has no label.');
    var bad = rows.filter(function (r) { return !r.ok; });
    return { ok: !bad.length, rows: rows, summary: bad.length ? plural(bad.length, 'link problem') + ': ' + bad[0].note : 'The link checks out.' };
  };

  /* ---- the email a test send would deliver ---- */
  // Plain text: subject-free, with the same words the HTML shows.
  T.emailText = function (m) {
    var tx = m.text || {}, parts = [];
    function t(k) { return tx[k] ? tx[k].text : ''; }
    if (t('headline')) parts.push(t('headline'));
    if (t('body')) parts.push(t('body'));
    if (t('cta')) parts.push(t('cta') + (m.link && m.link.url ? ': ' + m.link.url : ''));
    var f = m.footerInfo;
    if (f) { var line = [f.legal, f.address].filter(Boolean).join('\n'); if (line) parts.push('--\n' + line); }
    if (m.footer && m.footer.unsubscribe) parts.push('Unsubscribe: use the link in your email app, or reply STOP.');
    return parts.join('\n\n');
  };
  // Self-contained HTML (inline styles only), laid out as the chosen layout in light mode. The picture is a placeholder block
  // with its alt text until images are hosted (a data URI would be blocked by mail clients).
  T.emailHtml = function (m, colours) {
    var c = colours || { bg: '#FFFFFF', text: '#112019', heading: '#112019', ctaBg: '#1F5C46', ctaText: '#FFFFFF', footerBg: '#F4F6F0', muted: '#5B6B63' };
    var tx = m.text || {}, L = m.layoutSpec || { hero: 'full', align: 'center', width: 600 }, f = m.footerInfo || {};
    function t(k) { return tx[k] ? esc(tx[k].text) : ''; }
    var al = L.align === 'center' ? 'center' : 'left', hero = '';
    if (m.image && L.hero !== 'none') {
      var pad = L.hero === 'inset' ? 'padding:0 32px;' : '';
      hero = '<tr><td style="' + pad + '"><div role="img" aria-label="' + esc(m.image.alt) + '" style="background:#D9E3DC;height:' + (L.hero === 'inset' ? 160 : 220) + 'px;color:#34463C;font:14px/1.4 Arial,sans-serif;padding:16px;">' + esc(m.image.alt || 'Picture') + '</div></td></tr>';
    }
    var cta = tx.cta && tx.cta.text ? '<p style="margin:24px 0 0;"><a href="' + esc(m.link && m.link.url || '#') + '" style="background:' + c.ctaBg + ';color:' + c.ctaText + ';padding:12px 22px;border-radius:6px;text-decoration:none;font:600 16px Arial,sans-serif;display:inline-block;">' + t('cta') + '</a></p>' : '';
    return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>' + t('subject') + '</title></head>' +
      '<body style="margin:0;background:' + c.footerBg + ';"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">' +
      '<table role="presentation" width="' + L.width + '" cellpadding="0" cellspacing="0" style="max-width:100%;background:' + c.bg + ';">' +
      '<tr><td style="padding:20px 32px;text-align:' + al + ';font:700 20px Arial,sans-serif;color:' + c.heading + ';">' + esc(m.brand && m.brand.name || 'Fernway Outfitters') + '</td></tr>' + hero +
      '<tr><td style="padding:24px 32px;text-align:' + al + ';font:16px/1.5 Arial,sans-serif;color:' + c.text + ';"><h1 style="margin:0 0 12px;font:700 26px/1.2 Arial,sans-serif;color:' + c.heading + ';">' + t('headline') + '</h1><p style="margin:0;">' + t('body') + '</p>' + cta + '</td></tr>' +
      '<tr><td style="background:' + c.footerBg + ';padding:16px 32px;text-align:' + al + ';font:12px/1.5 Arial,sans-serif;color:' + c.muted + ';">' +
      (f.legal ? '<p style="margin:0 0 4px;">' + esc(f.legal) + '</p>' : '') + (f.address ? '<p style="margin:0 0 4px;">' + esc(f.address) + '</p>' : '') +
      (m.footer && m.footer.unsubscribe ? '<p style="margin:0;"><u>Unsubscribe</u> &middot; <u>Manage preferences</u></p>' : '') + '</td></tr></table></td></tr></table></body></html>';
  };
  // The request a test send makes. Returns null for channels that cannot be test-sent (push, social, web are previewed on devices).
  T.testPayload = function (m) {
    var tx = m.text || {};
    function t(k) { return tx[k] ? tx[k].text : ''; }
    if (m.base === 'email') return { channel: 'email', subject: '[Test] ' + t('subject'), body: T.emailText(m), html: T.emailHtml(m) };
    if (m.base === 'sms') return { channel: 'sms', body: (m.sms && m.sms.text) || t('sms') };
    return null;
  };
  T.TESTABLE = ['email', 'sms'];
})();
