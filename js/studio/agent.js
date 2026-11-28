/* Marketing Cloud - MC.studio.agent: "Ask the agent" edits for the content studio (docs/GAPS-PLAN.md F1).
   propose(doc, prompt) -> Promise<{ ok, source: 'rules'|'claude', steps: [{ id, text, changes, run }], note }>
   The agent never changes the design itself: it proposes steps, one per block it would touch, each shown as a readable
   diff (MC.studio.model.diff). A person accepts or rejects each step; apply(doc, steps, acceptedIds) builds the result and
   the editor logs the review (studio/review). Rules cover the common asks; with Claude connected, anything the rules do not
   understand goes to Claude, whose answer is validated against the model (unknown ids, keys or values are dropped). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var S = MC.studio = MC.studio || {};
  var Ag = S.agent = S.agent || {};
  function Mo() { return S.model; }
  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }

  Ag.EXAMPLES = ['Make the hero shorter', 'Move the offer above the products', 'Use our brand green on buttons', 'Hide the divider on phone', 'Center everything', 'Change the button to “Shop the sale”'];

  /* ---------------- finding blocks by the words people use ---------------- */
  function sections(doc) { return doc.root.children || []; }
  function topmost(list) { return list.filter(function (n) { return !list.some(function (o) { return o !== n && Mo().contains(o, n.id); }); }); }
  function named(doc, re) { var out = []; Mo().walk(doc, function (n) { if (n.id !== 'root' && n.name && re.test(n.name)) out.push(n); }); return out; }
  function ofType(doc, t) { var out = []; Mo().walk(doc, function (n) { if (n.type === t && !n.hidden) out.push(n); }); return out; }
  var WORDS = [
    [/^(hero|banner|top|intro)$/, function (d) {
      var by = named(d, /hero|banner/i); if (by.length) return by;
      var s = sections(d).filter(function (x) { return !x.lock && !/header|footer/i.test(x.name || '') && ofType({ root: x }, 'heading').length; });
      return s.slice(0, 1);
    }],
    [/^(offer|deal|promo|promotion|discount)$/, function (d) { var r = ofType(d, 'offer'); return r.length ? r : named(d, /offer|deal|promo/i); }],
    [/^(products?|items?|gear|range)$/, function (d) { var r = named(d, /product/i); return r.length ? r : topmost(ofType(d, 'product')).slice(0, 1).map(function (n) { var p = Mo().parentOf(d, n.id); return p && p.parent.id !== 'root' ? Mo().closest(d, n.id, function (x) { return Mo().parentOf(d, x.id) && Mo().parentOf(d, x.id).parent.id === 'root'; }) || n : n; }); }],
    [/^(buttons?|ctas?|call to actions?)$/, function (d) { return ofType(d, 'button'); }],
    [/^(headlines?|headings?|titles?)$/, function (d) { return ofType(d, 'heading'); }],
    [/^(images?|pictures?|photos?)$/, function (d) { return ofType(d, 'image'); }],
    [/^(footer|legal)$/, function (d) { var r = named(d, /footer/i); return r.length ? r : sections(d).slice(-1); }],
    [/^(header|logo)$/, function (d) { var r = named(d, /header/i); return r.length ? r : sections(d).slice(0, 1); }],
    [/^(dividers?|lines?|rules?)$/, function (d) { return ofType(d, 'divider'); }],
    [/^(spacers?|gaps?|space)$/, function (d) { return ofType(d, 'spacer'); }],
    [/^(text|copy|body|paragraphs?|words)$/, function (d) { return ofType(d, 'text'); }]
  ];
  function find(doc, phrase) {
    var w = str(phrase).toLowerCase().replace(/\b(the|our|my|a|an|section|block|part|area)\b/g, ' ').replace(/\s+/g, ' ').trim();
    if (!w) return [];
    for (var i = 0; i < WORDS.length; i++) if (WORDS[i][0].test(w)) { var r = WORDS[i][1](doc).filter(Boolean); if (r.length) return topmost(r); }
    var by = named(doc, new RegExp(w.replace(/[^a-z0-9 ]/g, ''), 'i')); return topmost(by);
  }
  Ag.find = find;

  /* ---------------- colours ---------------- */
  function rgb(h) { var m = /^#?([0-9a-f]{6})$/i.exec(str(h)); if (!m) return [0, 0, 0]; var n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function lum(h) { var c = rgb(h).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
  function contrast(a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  Ag.contrast = contrast;
  function hue(h) { var c = rgb(h).map(function (v) { return v / 255; }), mx = Math.max.apply(null, c), mn = Math.min.apply(null, c), d = mx - mn; if (!d) return -1; var r = c[0], g = c[1], b = c[2], x = mx === r ? ((g - b) / d) % 6 : (mx === g ? (b - r) / d + 2 : (r - g) / d + 4); return (x * 60 + 360) % 360; }
  var HUES = { green: 140, orange: 20, red: 5, blue: 215, yellow: 50 };
  function tokenFor(doc, word) {
    var c = doc.tokens.colors, w = str(word).toLowerCase();
    if (c[w]) return 'colors.' + w;
    if (w === 'primary' || w === 'brand') return 'colors.brand';
    if (w === 'dark' || w === 'black' || w === 'text') return 'colors.ink';
    if (w === 'white' || w === 'light') return 'colors.paper';
    if (HUES[w] !== undefined) {
      var best = null, bd = 999;
      ['brand', 'accent', 'ink', 'muted'].forEach(function (k) { var h = hue(c[k]); if (h < 0) return; var d = Math.min(Math.abs(h - HUES[w]), 360 - Math.abs(h - HUES[w])); if (d < bd) { bd = d; best = k; } });
      return best && bd < 60 ? 'colors.' + best : null;
    }
    return null;
  }
  function readable(doc, bg) { return contrast(bg, '#FFFFFF') >= contrast(bg, doc.tokens.colors.ink) ? '#FFFFFF' : doc.tokens.colors.ink; }

  /* ---------------- helpers ---------------- */
  function pad(v) {
    if (typeof v === 'number') return [v, v, v, v];
    var p = str(v).replace(/px/g, '').trim().split(/\s+/).map(Number).filter(function (x) { return !isNaN(x); });
    if (!p.length) return [0, 0, 0, 0];
    if (p.length === 1) return [p[0], p[0], p[0], p[0]];
    if (p.length === 2) return [p[0], p[1], p[0], p[1]];
    if (p.length === 3) return [p[0], p[1], p[2], p[1]];
    return p.slice(0, 4);
  }
  function fmtPad(p) { return p.map(function (x) { return Math.round(x) + 'px'; }).join(' '); }
  function sentence(s) { var m = /^(.+?[.!?])(\s|$)/.exec(s); return m ? m[1] : s; }
  var seq = 0;
  function step(text, run) { return { id: 's' + (++seq), text: text, run: run }; }
  function setStyle(id, style, bind) { return function (d) { return Mo().update(d, id, { style: style, bind: bind }); }; }

  /* ---------------- rules ---------------- */
  function liftTo(doc, node, anchor) {
    var a = Mo().path(doc, node.id), b = Mo().path(doc, anchor.id), i = 0;
    while (i < a.length && i < b.length && a[i].id === b[i].id) i++;
    if (i >= a.length || i >= b.length) return null;
    return { a: a[i], b: b[i], parent: a[i - 1] };
  }
  function ruleMove(doc, m) {
    var xs = find(doc, m[1]), ys = find(doc, m[3]), above = /above|before/.test(m[2]);
    if (!xs.length) return { err: 'I could not find “' + m[1].trim() + '”.' };
    if (!ys.length) return { err: 'I could not find “' + m[3].trim() + '”.' };
    var lift = liftTo(doc, xs[0], ys[0]);
    if (!lift) return { err: 'Those are the same block.' };
    var name = Mo().label(lift.a);
    return [step('Move ' + name + (above ? ' above ' : ' below ') + Mo().label(lift.b), function (d) {
      var b = Mo().parentOf(d, lift.b.id), a = Mo().parentOf(d, lift.a.id);
      if (!a || !b) return d;
      return Mo().move(d, lift.a.id, b.parent.id, b.index + (above ? 0 : 1));
    })];
  }
  function ruleShorter(doc, m) {
    var heroes = find(doc, 'hero'), grow = /taller|bigger|larger/.test(m[1]), f = grow ? 1.4 : 0.6, out = [];
    if (!heroes.length) return { err: 'I could not find the hero.' };
    var hero = heroes[0];
    out.push(step((grow ? 'Give' : 'Tighten') + ' the space around ' + Mo().label(hero), function (d) {
      var n = Mo().find(d, hero.id), p = pad(n.style.padding);
      return Mo().update(d, hero.id, { style: { padding: fmtPad([p[0] * f, p[1], p[2] * f, p[3]]) } });
    }));
    Mo().walk(hero, function (n) {
      if (n.id === hero.id) return;
      if (n.type === 'spacer') out.push(step((grow ? 'Make' : 'Shorten') + ' the spacer', function (d) { return Mo().update(d, n.id, { props: { height: Math.round((n.props.height || 24) * (grow ? 1.5 : 0.5)) } }); }));
      if (n.type === 'image') out.push(step((grow ? 'Show' : 'Shrink') + ' the picture ' + (grow ? 'full width' : 'to 70% of the width'), setStyle(n.id, { width: grow ? '100%' : '70%' })));
      if (n.type === 'text' && !grow && Mo().plain(n.props.html).length > 110) out.push(step('Cut ' + Mo().label(n) + ' to its first sentence', function (d) { return Mo().update(d, n.id, { props: { html: Mo().sanitiseInline(sentence(Mo().plain(n.props.html))) } }); }));
      if (n.type === 'heading' && !grow) { var fs = n.style.fontSize || 28; if (fs > 24) out.push(step('Make ' + Mo().label(n) + ' a little smaller', setStyle(n.id, { fontSize: Math.round(fs * 0.85) }))); }
    });
    return out;
  }
  function ruleColour(doc, m) {
    var target = str(m[1] || m[3]).toLowerCase(), tok = tokenFor(doc, target), btns = ofType(doc, 'button');
    if (!tok) return { err: 'I don’t know the colour “' + target + '”. Try brand, accent or a colour in your brand tokens.' };
    if (!btns.length) return { err: 'There are no buttons in this design.' };
    var val = Mo().tokenValue(doc.tokens, tok);
    return btns.map(function (b) {
      return step('Set the colour of ' + Mo().label(b) + ' to ' + (Mo().COLOR_LABEL[tok.split('.')[1]] || tok).toLowerCase() + ' (' + val + ')', function (d) {
        return Mo().update(d, b.id, { style: { background: val, color: readable(d, val) }, bind: { background: tok } });
      });
    });
  }
  function ruleSize(doc, m) {
    var bigger = /bigger|larger|increase/.test(m[1]), what = m[2], nodes = find(doc, what);
    if (!nodes.length) return { err: 'I could not find “' + what + '”.' };
    var out = [];
    nodes.forEach(function (n) { Mo().walk(n, function (x) { if (x.type === 'heading' || x.type === 'text' || x.type === 'button') out.push(x); }); });
    return out.map(function (x) { var fs = x.style.fontSize || 16; return step('Make ' + Mo().label(x) + (bigger ? ' bigger' : ' smaller'), setStyle(x.id, { fontSize: Math.max(10, Math.round(fs * (bigger ? 1.2 : 0.85))) })); });
  }
  function ruleAlign(doc, m) {
    var al = /cent/.test(m[1]) ? 'center' : (/right/.test(m[1]) ? 'right' : 'left'), out = [];
    Mo().walk(doc, function (n) { if (['heading', 'text', 'button', 'image', 'offer'].indexOf(n.type) >= 0 && (n.style.align || 'left') !== al && !n.hidden) out.push(n); });
    if (!out.length) return { err: 'Everything is already aligned that way.' };
    return out.map(function (n) { return step('Align ' + Mo().label(n) + ' ' + al, setStyle(n.id, { align: al })); });
  }
  function ruleSet(doc, m) {
    var what = str(m[1] || 'headline').toLowerCase(), val = str(m[2]).trim(), nodes = find(doc, what === 'subject' ? 'headline' : what);
    if (!nodes.length) return { err: 'I could not find the ' + what + '.' };
    var n = nodes[0]; Mo().walk(n, function (x) { if (n === nodes[0] && !/^(heading|button|text|offer)$/.test(n.type) && /^(heading|button|text|offer)$/.test(x.type) && n === nodes[0]) n = x; });
    if (n.type === 'button') return [step('Change the button to “' + val + '”', function (d) { return Mo().update(d, n.id, { props: { label: val } }); })];
    if (n.type === 'offer') return [step('Change the offer to “' + val + '”', function (d) { return Mo().update(d, n.id, { props: { text: val } }); })];
    return [step('Change ' + Mo().label(n) + ' to “' + val + '”', function (d) { return Mo().update(d, n.id, { props: { html: Mo().sanitiseInline(val) } }); })];
  }
  function ruleRemove(doc, m) {
    var nodes = find(doc, m[1]).filter(function (n) { return !n.lock && n.id !== 'root'; });
    if (!nodes.length) return { err: 'I could not find “' + m[1].trim() + '” (or it is locked by the brand).' };
    return nodes.map(function (n) { return step('Remove ' + Mo().label(n), function (d) { return Mo().remove(d, n.id); }); });
  }
  function ruleHide(doc, m) {
    var dev = /tablet/.test(m[2]) ? 'tablet' : 'phone', nodes = find(doc, m[1]);
    if (!nodes.length) return { err: 'I could not find “' + m[1].trim() + '”.' };
    return nodes.map(function (n) { return step('Hide ' + Mo().label(n) + ' on ' + dev, function (d) { return Mo().update(d, n.id, { hidden: true }, dev); }); });
  }
  function ruleSpace(doc, m) {
    var more = /more|add|increase/.test(m[1]), f = more ? 1.4 : 0.7, out = [];
    sections(doc).forEach(function (s) { if (s.lock) return; out.push(step((more ? 'Add space around ' : 'Tighten the space around ') + Mo().label(s), function (d) { var n = Mo().find(d, s.id), p = pad(n.style.padding); return Mo().update(d, s.id, { style: { padding: fmtPad([p[0] * f, p[1], p[2] * f, p[3]]) } }); })); });
    return out;
  }
  function ruleRound(doc, m) {
    var r = /square|sharp/.test(m[0]) ? 0 : 24;
    return ofType(doc, 'button').map(function (b) { return step('Make ' + Mo().label(b) + (r ? ' rounder' : ' square'), function (d) { return Mo().update(d, b.id, { style: { borderRadius: r } }); }); });
  }
  function ruleTrim(doc) {
    var out = [];
    ofType(doc, 'text').forEach(function (n) { var t = Mo().plain(n.props.html); if (t.length > 140 && !n.lock) out.push(step('Cut ' + Mo().label(n) + ' to its first sentence', function (d) { return Mo().update(d, n.id, { props: { html: Mo().sanitiseInline(sentence(t)) } }); })); });
    return out.length ? out : { err: 'None of the text is long enough to cut.' };
  }
  var RULES = [
    [/\b(?:move|put|place|bring)\s+(.+?)\s+(above|before|below|after|under)\s+(.+)$/i, ruleMove],
    [/\b(?:make|get|keep)\s+(?:the\s+)?hero\s+(shorter|smaller|tighter|taller|bigger|larger)/i, ruleShorter],
    [/\b(shorter|tighter|taller|bigger|larger)\s+hero\b/i, ruleShorter],
    [/\b(?:use|make|set|change|switch)\b.*?\b(?:(?:our\s+)?(brand|accent|green|orange|red|blue|dark|primary|ink)\b.*?\bbuttons?|buttons?\b.*?\b(?:to|in|with)\s+(?:our\s+|the\s+)?(?:brand\s+)?(brand|accent|green|orange|red|blue|dark|primary|ink))/i, ruleColour],
    [/\b(?:change|set|rewrite|make)\s+(?:the\s+)?(headline|heading|title|button|offer|subject)?\s*(?:text\s+|words\s+)?(?:to|say|read)\s+["“'‘](.+?)["”'’]?\s*$/i, ruleSet],
    [/\bhide\s+(.+?)\s+on\s+(phones?|mobile|tablets?)/i, function (d, m) { return ruleHide(d, [m[0], m[1], m[2]]); }],
    [/\b(?:remove|delete|drop|get rid of)\s+(.+)$/i, ruleRemove],
    [/\b(bigger|larger|smaller|increase|reduce|shrink)\s+(?:the\s+)?(headlines?|headings?|titles?|text|copy|buttons?)/i, function (d, m) { return ruleSize(d, [m[0], m[1], m[2]]); }],
    [/\bmake\s+(?:the\s+)?(headlines?|headings?|titles?|text|copy|buttons?)\s+(bigger|larger|smaller)/i, function (d, m) { return ruleSize(d, [m[0], m[2], m[1]]); }],
    [/\b(cent(?:er|re)|left|right)(?:[- ]align(?:ed)?)?\s+(?:everything|all|the text|it all)|\balign\s+(?:everything|all)\s+(?:to\s+the\s+|to\s+)?(cent(?:er|re)|left|right)/i, function (d, m) { return ruleAlign(d, [m[0], m[1] || m[2]]); }],
    [/\b(more|less|add|tighten|increase|reduce)\s+(?:space|spacing|padding|breathing room)/i, function (d, m) { return ruleSpace(d, [m[0], m[1]]); }],
    [/\b(?:rounder|round(?:ed)?\s+buttons?|square\s+buttons?|sharp\s+buttons?)/i, ruleRound],
    [/\b(?:shorter|trim|cut)\s+(?:the\s+)?(?:copy|text|words)|\bless\s+(?:copy|text|words)/i, ruleTrim]
  ];
  // The prompt may hold several asks: split on "and", "then" and ";" when another instruction starts.
  function parts(prompt) {
    return str(prompt).split(/\s*;\s*|\s+and then\s+|\s+then\s+|\s+and\s+(?=(?:move|put|place|make|use|set|hide|remove|delete|center|centre|change|add|cut)\b)/i).map(function (s) { return s.trim().replace(/[.!]+$/, ''); }).filter(Boolean);
  }
  function runRules(doc, prompt) {
    var steps = [], notes = [];
    parts(prompt).forEach(function (p) {
      var hit = false;
      for (var i = 0; i < RULES.length && !hit; i++) {
        var m = RULES[i][0].exec(p);
        if (!m) continue;
        hit = true;
        var r = RULES[i][1](doc, m);
        if (r && r.err) notes.push(r.err); else (r || []).forEach(function (s) { steps.push(s); });
      }
      if (!hit) notes.push('unknown:' + p);
    });
    return { steps: steps, notes: notes };
  }

  /* ---------------- Claude, validated ---------------- */
  var STYLE_KEYS = { color: 'hex', background: 'hex', fontSize: 'num', fontWeight: 'num', lineHeight: 'num', align: 'align', padding: 'css', margin: 'css', borderRadius: 'num', width: 'css' };
  var PROP_KEYS = { html: 'html', label: 'text', href: 'text', alt: 'text', text: 'text', height: 'num', level: 'num', code: 'text', ends: 'text' };
  function coerce(kind, v) {
    if (kind === 'hex') return Mo().isHex(v) ? String(v) : null;
    if (kind === 'num') { var n = Number(v); return isFinite(n) && n >= 0 && n < 2000 ? n : null; }
    if (kind === 'align') return ['left', 'center', 'right'].indexOf(v) >= 0 ? v : null;
    if (kind === 'css') return /^[0-9a-z%.\s]{1,40}$/i.test(str(v)) ? str(v) : null;
    if (kind === 'html') return Mo().sanitiseInline(v);
    return str(v).slice(0, 400);
  }
  function validateOps(doc, ops) {
    var steps = [];
    (Array.isArray(ops) ? ops : []).slice(0, 40).forEach(function (o) {
      if (!o || typeof o !== 'object') return;
      var n = o.id ? Mo().find(doc, str(o.id)) : null;
      if (!n || n.lock === 'brand') return;
      var text = str(o.text).slice(0, 140) || 'Edit ' + Mo().label(n), dev = o.device === 'tablet' || o.device === 'phone' ? o.device : undefined;
      if (o.op === 'set_style' && STYLE_KEYS[o.key]) { var v = coerce(STYLE_KEYS[o.key], o.value); if (v !== null) { var st = {}; st[o.key] = v; steps.push(step(text, function (d) { return Mo().update(d, n.id, { style: st }, dev); })); } }
      else if (o.op === 'set_prop' && PROP_KEYS[o.key]) { var pv = coerce(PROP_KEYS[o.key], o.value); if (pv !== null) { var pr = {}; pr[o.key] = pv; steps.push(step(text, function (d) { return Mo().update(d, n.id, { props: pr }, dev); })); } }
      else if (o.op === 'hide') steps.push(step(text, function (d) { return Mo().update(d, n.id, { hidden: true }, dev); }));
      else if (o.op === 'remove' && n.id !== 'root') steps.push(step(text, function (d) { return Mo().remove(d, n.id); }));
      else if (o.op === 'move' && o.parentId && Mo().find(doc, str(o.parentId))) steps.push(step(text, function (d) { return Mo().move(d, n.id, str(o.parentId), Math.max(0, o.index | 0)); }));
    });
    return steps;
  }
  function compact(doc) {
    function go(n) { var o = { id: n.id, type: n.type }; if (n.name) o.name = n.name; var t = Mo().textOf(n); if (t) o.text = t.slice(0, 80); if (n.type === 'button' || n.type === 'section') o.style = { background: n.style.background, padding: n.style.padding }; if (n.lock) o.locked = true; if (n.children) o.children = n.children.map(go); return o; }
    return JSON.stringify({ kind: doc.kind, brand: doc.tokens.colors, tree: go(doc.root) });
  }
  function askClaude(doc, prompt) {
    var AI = MC.ai;
    if (!AI || !AI.isOn || !AI.isOn() || !AI.call) return Promise.resolve(null);
    var schema = { type: 'object', additionalProperties: false, required: ['ops'], properties: { ops: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['op', 'id', 'text'],
      properties: { op: { type: 'string', enum: ['set_style', 'set_prop', 'hide', 'remove', 'move'] }, id: { type: 'string' }, key: { type: 'string' }, value: { type: 'string' }, device: { type: 'string' }, parentId: { type: 'string' }, index: { type: 'number' }, text: { type: 'string' } } } } } };
    var system = 'You edit a marketing design for a person. Reply only with the smallest list of edits that does what they asked, as operations on the blocks listed in the design. ' +
      'Never touch blocks marked locked. Colours are hex. Sizes are numbers in px. align is left, center or right. "text" is a short plain description of each edit ("Shorten the hero heading").';
    return AI.call({ system: system, user: 'Design: ' + compact(doc) + '\nRequest: ' + str(prompt).slice(0, 400), schema: schema, maxTokens: 1500, effort: 'low', kind: 'task', name: 'studio-edit', timeoutMs: 20000 }).then(function (r) {
      if (!r || !r.ok || !r.data) return null;
      if (AI.noteRun) AI.noteRun('task');
      return validateOps(doc, r.data.ops);
    }, function () { return null; });
  }

  /* ---------------- public ---------------- */
  function finish(doc, steps, source, note) {
    var out = [];
    steps.forEach(function (s) {
      var changes;
      try { changes = Mo().diff(doc, s.run(doc)); } catch (e) { changes = []; }
      if (changes.length) out.push({ id: s.id, text: s.text, changes: changes, run: s.run });
    });
    return { ok: out.length > 0, source: source, steps: out, note: out.length ? (note || '') : (note || 'Nothing would change.') };
  }
  Ag.propose = function (doc, prompt) {
    seq = 0;
    var p = str(prompt).trim();
    if (!p) return Promise.resolve({ ok: false, source: 'rules', steps: [], note: 'Say what you want changed, for example “Make the hero shorter”.' });
    var r = runRules(doc, p), unknown = r.notes.filter(function (n) { return n.indexOf('unknown:') === 0; }), real = r.notes.filter(function (n) { return n.indexOf('unknown:') !== 0; });
    if (!unknown.length) return Promise.resolve(finish(doc, r.steps, 'rules', real.join(' ')));
    return askClaude(doc, p).then(function (cs) {
      if (cs && cs.length) return finish(doc, r.steps.concat(cs), 'claude', real.join(' '));
      if (r.steps.length) return finish(doc, r.steps, 'rules', 'I did not understand “' + unknown[0].slice(8) + '”. ' + real.join(' '));
      return { ok: false, source: 'rules', steps: [], note: (real[0] || 'I did not understand that yet.') + ' Try: ' + Ag.EXAMPLES.slice(0, 3).join('; ') + '.' + (MC.ai && MC.ai.isOn && MC.ai.isOn() ? '' : ' Connect Claude for open-ended edits.') };
    });
  };
  // apply(doc, steps, acceptedIds) -> the design with only the accepted steps applied, in order.
  Ag.apply = function (doc, steps, accepted) {
    var out = doc;
    steps.forEach(function (s) { if (accepted.indexOf(s.id) >= 0) out = s.run(out); });
    return out;
  };
})();
