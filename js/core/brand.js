/* Marketing Cloud - MC.brand: the brand book and brand scoring (Phase 5, lane J).
   The brand book is one world slice (world.brandBook), changed only by the logged catalog action brand/update (js/core/catalog.js
   block "brand", at the end of this file because it needs MC.catalog). It shows what used to be hidden in code: the voice pillars and
   do / don't pairs (MC.copy.VOICE) and the approved claims (MC.copy DEFAULT_CLAIMS) in the sample, and the voice found from the site
   during setup in a real workspace. Banned words and length limits stay in world.guardrails.brand (the checks read them there); this
   file reads and, through guardrails/update, writes them so there is one place to change them.
   Scoring is a pure read over MC.copy.check plus four rules the copy checks do not have (preferred terms, don't examples, expired
   claims, mandatory disclaimers). Nothing is random, nothing reads a clock but the world's tick, so the same copy always scores the
   same. Pure parts load in Node (tools/brand-test.js). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var B = MC.brand = MC.brand || {};
  var assign = Object.assign;

  function CP() { return MC.copy || {}; }
  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
  function esc(s) { return str(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function phraseRe(p) { return /^[a-z' -]+$/i.test(p) ? new RegExp('\\b' + esc(p) + '\\b', 'i') : new RegExp(esc(p), 'i'); }
  function norm(s) { return str(s).toLowerCase().replace(/[^a-z0-9%$]+/g, ' ').trim(); }
  function cap1(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function isReal(world) { return !!(world && world.meta && world.meta.real); }

  /* ======================= the book ======================= */
  B.LIMITS = { voiceNote: 400, pillars: 8, pairs: 12, preferred: 30, claims: 60, disclaimers: 20 };
  B.EXPIRY_SOON_DAYS = 30;
  var TEXT_FIELDS = ['subject', 'preheader', 'headline', 'body', 'cta', 'sms', 'pushTitle', 'pushBody', 'socialText', 'socialHeadline'];
  B.TEXT_FIELDS = TEXT_FIELDS;

  // Sample defaults: the copy that used to be hidden in js/core/copy.js, plus who owns each claim and when it needs a re-check.
  var SAMPLE_CLAIM_META = {
    'returns-60': { owner: 'Dana Whitfield', expiry: '2027-01-31' },
    primaloft: { owner: 'Priya Raman', expiry: '' },
    'field-tested': { owner: 'Priya Raman', expiry: '2026-12-20' }
  };
  var SAMPLE_PREFERRED = [
    { id: 'pf-crew', use: 'the Fernway crew', avoid: ['our team', 'our staff'] },
    { id: 'pf-gear', use: 'gear', avoid: ['merchandise', 'products'] },
    { id: 'pf-shop', use: 'shop', avoid: ['purchase'] }
  ];
  var SAMPLE_DISCLAIMERS = [
    { id: 'dc-pct25', scope: 'offer', ref: 'pct25', text: 'Excludes gift cards.' },
    { id: 'dc-jacket', scope: 'product', ref: 'p-insulated-jacket', text: 'Warmth depends on layers and conditions.' }
  ];
  function realVoice() {
    try {
      var A = MC.api;
      if (A && A.isReal && A.isReal()) { var b = A.local(A.active(), 'brand'); return b && typeof b.voice === 'string' ? b.voice : ''; }
    } catch (e) { /* no browser storage */ }
    return '';
  }
  B.defaults = function (world) {
    var cp = CP(), V = cp.VOICE || { pillars: [], pairs: [] };
    if (isReal(world)) {
      return { ver: 0, confirmed: false, voiceNote: realVoice(), pillars: [], pairs: [], preferred: [], claims: [], disclaimers: [], source: 'setup' };
    }
    return {
      ver: 0, confirmed: false, source: 'sample',
      voiceNote: 'Plain and specific, written by people who have been outside. Warm, never pushy.',
      pillars: (V.pillars || []).map(function (p) { return { id: p.id, title: p.title, text: p.text }; }),
      pairs: (V.pairs || []).map(function (p, i) { return { id: 'pr' + (i + 1), dont: p.dont, doText: p.doText, why: p.why }; }),
      preferred: clone(SAMPLE_PREFERRED),
      claims: ((cp.DEFAULT_BRAND && cp.DEFAULT_BRAND.claims) || []).map(function (c) {
        var m = SAMPLE_CLAIM_META[c.id] || {}, o = { id: c.id, text: c.text, source: c.source || '', owner: m.owner || '', expiry: m.expiry || '' };
        if (c.match) o.match = c.match.slice();
        return o;
      }),
      disclaimers: clone(SAMPLE_DISCLAIMERS)
    };
  };
  // The book in force: what the person (or an agent they approved) saved, over the defaults.
  B.get = function (world) {
    var d = B.defaults(world), s = world && world.brandBook;
    if (!s) return d;
    var out = assign({}, d, s);
    ['pillars', 'pairs', 'preferred', 'claims', 'disclaimers'].forEach(function (k) { if (!Array.isArray(out[k])) out[k] = d[k]; });
    return out;
  };
  B.saved = function (world) { return !!(world && world.brandBook); };

  /* ---- claims: owner and expiry ---- */
  function todayDay(world) { return world && world.meta && MC.time ? MC.time.dayOf(world.meta.tick) : null; }
  // claimState(claim, world) -> { state: 'ok'|'none'|'soon'|'expired', days: number|null, label }
  B.claimState = function (c, world) {
    var ymd = c && c.expiry;
    if (!ymd) return { state: 'none', days: null, label: 'No expiry' };
    var ed = MC.time && MC.time.dayOfDisplayYmd ? MC.time.dayOfDisplayYmd(ymd) : null, t = todayDay(world);
    if (ed === null || t === null) return { state: 'ok', days: null, label: 'Expires ' + ymd };
    var left = ed - t;
    if (left < 0) return { state: 'expired', days: left, label: 'Expired ' + MC.time.dayLabel(ed) };
    if (left <= B.EXPIRY_SOON_DAYS) return { state: 'soon', days: left, label: left === 0 ? 'Expires today' : 'Expires in ' + left + (left === 1 ? ' day' : ' days') };
    return { state: 'ok', days: left, label: 'Expires ' + MC.time.dayLabel(ed) };
  };
  B.liveClaims = function (world) {
    // P7B-W4: a claim whose evidence has all expired is no longer allowed either
    return B.get(world).claims.filter(function (c) { return B.claimState(c, world).state !== 'expired' && !(MC.cdx && MC.cdx.claimEvidence && MC.cdx.claimEvidence(world, c.id).state === 'expired'); });
  };
  B.expiring = function (world) {
    return B.get(world).claims.map(function (c) { return { claim: c, st: B.claimState(c, world) }; }).filter(function (x) { return x.st.state === 'soon' || x.st.state === 'expired'; });
  };

  // The brand object MC.copy.check reads: guardrail words and limits, with the approved claims that have not expired.
  B.effective = function (world) {
    var g = (world && world.guardrails && world.guardrails.brand) || {}, out = assign({}, g);
    out.claims = B.liveClaims(world).map(function (c) { var o = { id: c.id, text: c.text, source: c.source }; if (c.match) o.match = c.match; return o; });
    return out;
  };

  /* ======================= scoring ======================= */
  var BRAND_IDS = { banned: 1, caps: 1 };
  var CLAIM_IDS = { claims: 1, scarcity: 1, urgency: 1, offer: 1 };
  function limitOf(field, brand) { return field === 'subject' ? (brand.maxSubject || CP().LIMITS.subject) : CP().LIMITS[field]; }
  function fieldsOf(channel) {
    var F = (CP().FIELDS || {})[channel] || (CP().FIELDS || {}).email || [];
    return F.filter(function (k) { return TEXT_FIELDS.indexOf(k) >= 0; });
  }
  function label(field) { return (CP().FIELD_LABEL || {})[field] || field; }
  function swapTerm(text, hit, use) {
    return text.replace(phraseRe(hit), function (m) { return m.charAt(0) === m.charAt(0).toUpperCase() && m.charAt(0) !== m.charAt(0).toLowerCase() ? cap1(use) : use; });
  }
  // The phrases in `text` the book prefers a different word for: [{ avoid, use, id }].
  function preferredHits(book, text) {
    var out = [];
    (book.preferred || []).forEach(function (p) {
      (p.avoid || []).forEach(function (a) { if (a && phraseRe(a).test(text)) out.push({ avoid: a, use: p.use, id: p.id }); });
    });
    return out;
  }
  function pairHit(book, text) {
    var t = norm(text), out = null;
    (book.pairs || []).forEach(function (p) { if (!out && p.dont && norm(p.dont).length >= 8 && t.indexOf(norm(p.dont)) >= 0) out = p; });
    return out;
  }
  function expiredClaimHit(world, book, text) {
    var t = str(text).toLowerCase(), out = null;
    book.claims.forEach(function (c) {
      if (out || B.claimState(c, world).state !== 'expired') return;
      [c.text].concat(c.match || []).forEach(function (m) { if (m && t.indexOf(str(m).toLowerCase()) >= 0) out = c; });
    });
    return out;
  }
  function disclaimerNeeds(book, v) {
    return (book.disclaimers || []).filter(function (d) {
      return d.text && ((d.scope === 'offer' && d.ref && v.offer === d.ref) || (d.scope === 'product' && d.ref && v.productId === d.ref));
    });
  }
  function textOf(v, fields) { var f = v.fields || {}; return fields.map(function (k) { return str(f[k]); }).join(' \n '); }

  function readScore(grade, maxGrade) { return grade === null ? 100 : clamp(Math.round(100 - 14 * Math.max(0, grade - maxGrade)), 0, 100); }
  function lenScore(len, max) { return !max || len <= max ? 100 : clamp(Math.round(100 - ((len - max) / max) * 200), 0, 100); }

  // One line (one field) of a variant, scored four ways.
  function scoreLine(world, book, brand, v, field, ctx) {
    var cp = CP(), text = str((v.fields || {})[field]), max = limitOf(field, brand), issues = [], edit = null;
    var tmp = { channel: v.channel, offer: v.offer, productId: v.productId, tone: v.tone, offerEnd: v.offerEnd, fields: {} };
    tmp.fields[field] = text;
    var checks = text.trim() ? cp.check(tmp, brand, ctx) : [];
    var brandS = 100, claimsS = 100;
    checks.forEach(function (c) {
      if (c.status === 'pass') return;
      if (BRAND_IDS[c.id]) { brandS -= c.status === 'fail' ? 35 : 10; issues.push({ id: c.id, group: 'brand', status: c.status, detail: c.detail }); }
      else if (c.id === 'claims' || c.id === 'scarcity' || c.id === 'urgency') { claimsS -= c.status === 'fail' ? 40 : 15; issues.push({ id: c.id, group: 'claims', status: c.status, detail: c.detail }); }
      else return;
      if (!edit && c.fix && c.fix.field === field && c.fix.value !== text) edit = { field: field, value: c.fix.value, why: c.label + ': ' + c.detail };
    });
    preferredHits(book, text).forEach(function (h) {
      brandS -= 12; issues.push({ id: 'preferred', group: 'brand', status: 'warn', detail: 'Say “' + h.use + '” rather than “' + h.avoid + '”.' });
      if (!edit) edit = { field: field, value: swapTerm(text, h.avoid, h.use), why: 'Preferred term: ' + h.use };
    });
    var ec = expiredClaimHit(world, book, text);
    if (ec) { claimsS -= 40; issues.push({ id: 'expired', group: 'claims', status: 'fail', detail: 'The claim “' + ec.text + '” has expired. Check the source and renew it, or reword.' }); }
    var grade = text.trim() && text.trim().split(/\s+/).length >= 6 ? cp.grade(text) : null;
    var len = text ? (cp.measure ? cp.measure(text, v) : text.length) : 0;
    return { field: field, label: label(field), text: text, len: len, max: max || null, grade: grade,
      brand: clamp(brandS, 0, 100), claims: clamp(claimsS, 0, 100), readability: readScore(grade, brand.maxGrade || 8), length: lenScore(len, max),
      issues: issues, edit: edit };
  }

  // score(world, variant, ctx?) -> { score, brand, claims, readability, length, grade, rules, failing, suggested, lines }
  // variant: { channel, fields, offer?, productId?, tone?, campaignId?, offerEnd? }
  B.score = function (world, variant, ctx0) {
    var cp = CP(), v = variant || {}, book = B.get(world), brand = B.effective(world), ch = (cp.FIELDS || {})[v.channel] ? v.channel : 'email';
    v = assign({}, v, { channel: ch, fields: v.fields || {} });
    var ctx = cp.ctxOf ? cp.ctxOf(v, ctx0) : ctx0;
    var checks = cp.check(v, brand, ctx), rules = [], flds = fieldsOf(ch), all = textOf(v, flds);
    checks.forEach(function (c) {
      var g = BRAND_IDS[c.id] ? 'brand' : (CLAIM_IDS[c.id] ? 'claims' : null);
      if (g) rules.push({ id: c.id, group: g, label: c.label, status: c.status, detail: c.detail, fix: c.fix || null });
    });
    // preferred terms: one rule for the whole variant
    var pref = null;
    flds.forEach(function (k) { if (pref) return; var hs = preferredHits(book, str(v.fields[k])); if (hs.length) pref = { k: k, h: hs[0] }; });
    if (pref) rules.push({ id: 'preferred', group: 'brand', label: 'Preferred words', status: 'warn',
      detail: 'Say “' + pref.h.use + '” rather than “' + pref.h.avoid + '” in the ' + label(pref.k).toLowerCase() + '.', fix: { field: pref.k, value: swapTerm(str(v.fields[pref.k]), pref.h.avoid, pref.h.use) } });
    else if ((book.preferred || []).length) rules.push({ id: 'preferred', group: 'brand', label: 'Preferred words', status: 'pass', detail: 'Uses your preferred words.' });
    var pair = pairHit(book, all);
    if (pair) rules.push({ id: 'pairs', group: 'brand', label: 'Voice examples', status: 'warn', detail: 'Matches a “don’t” example from your voice: “' + pair.dont + '”. ' + (pair.why || ''), fix: null });
    var ex = null;
    flds.forEach(function (k) { if (!ex) { var c = expiredClaimHit(world, book, str(v.fields[k])); if (c) ex = { k: k, c: c }; } });
    if (ex) rules.push({ id: 'expired', group: 'claims', label: 'Claim expired', status: 'fail', detail: 'The claim “' + ex.c.text + '” expired ' + B.claimState(ex.c, world).label.replace('Expired ', '') + '. Check the source and renew it, or reword.', fix: null });
    var needs = disclaimerNeeds(book, v), missing = needs.filter(function (d) { return norm(all).indexOf(norm(d.text)) < 0; });
    if (needs.length) {
      if (missing.length) {
        var d0 = missing[0], mf = (cp.MAIN || {})[ch], cur = str(v.fields[mf]), next = cur ? cur.replace(/\s*reply stop to opt out\.?$/i, '') + ' ' + d0.text : d0.text;
        if (/reply stop to opt out/i.test(cur)) next += (cp.OPT_OUT ? ' ' + cp.OPT_OUT : ' Reply STOP to opt out.');
        var fits = !limitOf(mf, brand) || (cp.measure ? cp.measure(next, v) : next.length) <= limitOf(mf, brand);
        rules.push({ id: 'disclaimer', group: 'claims', label: 'Required wording', status: 'warn', detail: 'Add “' + d0.text + '”' + (fits ? '' : ' (it doesn’t fit here; put it on the landing page)') + '.', fix: fits && mf ? { field: mf, value: next } : null });
      } else rules.push({ id: 'disclaimer', group: 'claims', label: 'Required wording', status: 'pass', detail: 'Carries the wording this offer or product needs.' });
    }
    var failing = rules.filter(function (r) { return r.status !== 'pass'; });
    // lines
    var lines = flds.filter(function (k) { return str(v.fields[k]).trim(); }).map(function (k) { return scoreLine(world, book, brand, v, k, ctx); });
    function avg(key) { return lines.length ? Math.round(lines.reduce(function (a, l) { return a + l[key]; }, 0) / lines.length) : 100; }
    function pen(g) { return rules.filter(function (r) { return r.group === g; }).reduce(function (a, r) { return a + (r.status === 'fail' ? 30 : r.status === 'warn' ? 10 : 0); }, 0); }
    var brandS = clamp(100 - pen('brand'), 0, 100), claimsS = clamp(100 - pen('claims'), 0, 100), readS = avg('readability'), lenS = avg('length');
    var grades = lines.filter(function (l) { return l.grade !== null; }).map(function (l) { return l.grade; });
    var score = clamp(Math.round(100 - pen('brand') - pen('claims') - (100 - readS) * 0.15 - (100 - lenS) * 0.15), 0, 100);
    var suggested = [], seen = {};
    failing.sort(function (a, b) { return (a.status === 'fail' ? 0 : 1) - (b.status === 'fail' ? 0 : 1); });
    failing.forEach(function (r) {
      if (!r.fix || seen[r.fix.field + r.id]) return; seen[r.fix.field + r.id] = 1;
      suggested.push({ field: r.fix.field, label: label(r.fix.field), rule: r.label, why: r.detail, before: str(v.fields[r.fix.field]), value: r.fix.value });
    });
    return { score: score, brand: brandS, claims: claimsS, readability: readS, length: lenS, grade: grades.length ? Math.round(Math.max.apply(null, grades) * 10) / 10 : null,
      rules: rules, failing: failing, suggested: suggested, lines: lines, channel: ch };
  };
  B.band = function (score) { return score >= 85 ? 'good' : (score >= 60 ? 'warn' : 'crit'); };
  B.bandLabel = function (score) { return score >= 85 ? 'On brand' : (score >= 60 ? 'Needs a look' : 'Off brand'); };

  // Applies the first suggested edit (or all of them) and returns the new fields; never mutates.
  B.applyEdits = function (variant, edits) {
    var f = assign({}, variant.fields || {});
    (edits || []).forEach(function (e) { f[e.field] = e.value; });
    return f;
  };

  // compare(world, variants, ctx?) -> { items:[{ variant, result }], fields:[...], best: index } (variants share a channel).
  B.compare = function (world, variants, ctx) {
    var items = (variants || []).map(function (v) { return { variant: v, result: B.score(world, v, ctx) }; });
    var fields = [];
    items.forEach(function (it) { it.result.lines.forEach(function (l) { if (fields.indexOf(l.field) < 0) fields.push(l.field); }); });
    var order = fieldsOf(items.length ? items[0].result.channel : 'email');
    fields.sort(function (a, b) { return order.indexOf(a) - order.indexOf(b); });
    var best = -1;
    items.forEach(function (it, i) { if (best < 0 || it.result.score > items[best].result.score) best = i; });
    return { items: items, fields: fields, best: best };
  };

  /* ======================= the agent's draft ("Is this how you sound?") ======================= */
  // Reads what the workspace already says: its voice note from setup, its best copy (live and draft variants, ranked by the
  // copy model) and its worst. Returns a draft book plus the evidence the decision card shows. Pure; no clock, no random.
  B.draft = function (world) {
    var cur = B.get(world), cp = CP(), out = clone(cur), evidence = [], vs = [];
    out.confirmed = false;
    var all = world && world.variants && world.variants.byId ? Object.keys(world.variants.byId).sort() : [];
    all.forEach(function (id) {
      var v = world.variants.byId[id];
      if (v && v.status !== 'retired' && v.fields && cp.score) { try { vs.push({ v: v, s: cp.score(v).score }); } catch (e) { /* skip */ } }
    });
    vs.sort(function (a, b) { return (b.s - a.s) || (a.v.id < b.v.id ? -1 : 1); });
    var best = vs.filter(function (x) { return !B.score(world, x.v).failing.some(function (r) { return r.status === 'fail'; }); });
    var worst = vs.slice().reverse().map(function (x) { return { x: x, r: B.score(world, x.v) }; }).filter(function (y) { return y.r.failing.some(function (r) { return r.status === 'fail'; }); });
    if (isReal(world) && !out.voiceNote) out.voiceNote = '';
    // The pairs: the strongest copy that passes every rule is a "do"; copy that failed a rule, with its reason, is a "don't".
    var have = {};
    (out.pairs || []).forEach(function (p) { have[norm(p.doText)] = 1; });
    var added = 0;
    for (var i = 0; i < best.length && i < worst.length && added < 2; i++) {
      var v = best[i].v, ch = cp.HOOK ? cp.HOOK[v.channel] : 'subject', doT = str(v.fields[ch]).trim(), w = worst[i], dontT = str(w.x.v.fields[cp.HOOK[w.x.v.channel]]).trim();
      var rule = w.r.failing.filter(function (r) { return r.status === 'fail'; })[0];
      if (!doT || !dontT || have[norm(doT)] || doT === dontT) continue;
      have[norm(doT)] = 1; added++;
      out.pairs = (out.pairs || []).concat([{ id: 'pr-auto-' + added, dont: dontT, doText: doT, why: rule ? rule.label + ': ' + rule.detail : '' }]).slice(0, B.LIMITS.pairs);
    }
    evidence.push({ label: 'Copy read', value: vs.length + (vs.length === 1 ? ' variant' : ' variants') });
    if (best.length) evidence.push({ label: 'Best performing', value: str(best[0].v.fields[cp.HOOK[best[0].v.channel]]).slice(0, 80) });
    if (isReal(world)) evidence.push({ label: 'Voice from your site', value: out.voiceNote || 'Nothing found. Add a sentence below.' });
    if (isReal(world) && !out.pillars.length) {
      var n = norm(out.voiceNote);
      out.pillars = [{ id: 'pl1', title: 'Plain and honest', text: 'Say what the product does and what the offer is. If we can’t back a claim, we don’t make it.' }];
      if (/\byou\b/.test(n)) out.pillars.push({ id: 'pl2', title: 'Talk to one person', text: 'Write to “you”, one reader at a time.' });
      if (/calm|few exclamation/.test(n)) out.pillars.push({ id: 'pl3', title: 'Calm', text: 'Few exclamation marks, no shouting.' });
    }
    return { book: out, evidence: evidence, nBest: best.length, nWorst: worst.length };
  };

  /* ======================= banned words (one place) ======================= */
  B.banned = function (world) { return ((world && world.guardrails && world.guardrails.brand && world.guardrails.brand.banned) || []).slice(); };

  /* ======================= validation (used by the brand/update action) ======================= */
  function isYmd(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s); }
  function listErr(arr, max, what, each) {
    if (!Array.isArray(arr) || arr.length > max) return 'Up to ' + max + ' ' + what + '.';
    var seen = {};
    for (var i = 0; i < arr.length; i++) {
      var x = arr[i];
      if (!isObj(x)) return 'Each entry needs its fields.';
      if (typeof x.id !== 'string' || !x.id.trim() || x.id.length > 40) return 'Each entry needs an id of 1–40 characters.';
      if (seen[x.id]) return 'Entry ids must be unique (' + x.id + ').';
      seen[x.id] = 1;
      var e = each(x); if (e) return e;
    }
    return null;
  }
  function txt(x, k, max, req, what) {
    var v = x[k];
    if (v === undefined || v === null || v === '') return req ? what + ' can’t be empty.' : null;
    if (typeof v !== 'string' || v.length > max) return what + ' is limited to ' + max + ' characters.';
    return null;
  }
  B.patchError = function (p) {
    if (!isObj(p) || !Object.keys(p).length) return 'Nothing to change.';
    var ks = Object.keys(p), e = null;
    for (var i = 0; i < ks.length && !e; i++) {
      var k = ks[i], v = p[k];
      if (k === 'voiceNote') e = typeof v === 'string' && v.length <= B.LIMITS.voiceNote ? null : 'The voice note is limited to ' + B.LIMITS.voiceNote + ' characters.';
      else if (k === 'confirmed') e = typeof v === 'boolean' ? null : 'Confirmed is yes or no.';
      else if (k === 'pillars') e = listErr(v, B.LIMITS.pillars, 'voice pillars', function (x) { return txt(x, 'title', 60, true, 'A pillar title') || txt(x, 'text', 240, false, 'A pillar'); });
      else if (k === 'pairs') e = listErr(v, B.LIMITS.pairs, 'do and don’t examples', function (x) { return txt(x, 'dont', 200, true, 'The don’t example') || txt(x, 'doText', 200, true, 'The do example') || txt(x, 'why', 200, false, 'The reason'); });
      else if (k === 'preferred') e = listErr(v, B.LIMITS.preferred, 'preferred words', function (x) {
        if (typeof x.use !== 'string' || !x.use.trim() || x.use.length > 40) return 'A preferred word needs 1–40 characters.';
        if (!Array.isArray(x.avoid) || !x.avoid.length || x.avoid.length > 6) return 'List 1–6 words or phrases it replaces.';
        for (var a = 0; a < x.avoid.length; a++) if (typeof x.avoid[a] !== 'string' || !x.avoid[a].trim() || x.avoid[a].length > 40) return 'Words it replaces need 1–40 characters.';
        return null;
      });
      else if (k === 'claims') e = listErr(v, B.LIMITS.claims, 'approved claims', function (x) {
        var t = txt(x, 'text', 200, true, 'Claim text') || txt(x, 'source', 200, false, 'A claim source') || txt(x, 'owner', 60, false, 'A claim owner');
        if (t) return t;
        if (x.expiry && !isYmd(x.expiry)) return 'An expiry date looks like 2027-01-31.';
        if (x.match !== undefined) {
          if (!Array.isArray(x.match) || x.match.length > 12) return 'Up to 12 alternate phrasings per claim.';
          for (var m = 0; m < x.match.length; m++) if (typeof x.match[m] !== 'string' || !x.match[m].trim() || x.match[m].length > 80) return 'Alternate phrasings need 1–80 characters.';
        }
        return null;
      });
      else if (k === 'disclaimers') e = listErr(v, B.LIMITS.disclaimers, 'required wordings', function (x) {
        if (x.scope !== 'offer' && x.scope !== 'product') return 'Required wording applies to an offer or a product.';
        if (typeof x.ref !== 'string' || !x.ref.trim() || x.ref.length > 60) return 'Choose the offer or product it applies to.';
        return txt(x, 'text', 240, true, 'The wording');
      });
      else e = 'Unknown brand book field ' + k + '.';
    }
    return e;
  };

  // The logged action brand/update lives in js/core/catalog.js, block "brand".
})();
