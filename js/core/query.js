/* Marketing Cloud - MC.query: the audience query language (Phase 7, lane N5, F4).
   A readable text form of an audience rule, over attributes, activity (events with time windows), orders, journeys and other audiences.
   It round-trips with the builder: parse(print(rule)) gives back canon(rule), the same definition the builder holds. Pure functions of the
   rule and the world passed in (never reads the store): the caller supplies the world.

     orders >= 2 and region in (West, South)
     ordered within 30 days
     not opened email within 14 days
     never clicked sms
     ordered between 30 and 90 days ago
     last_order_days > 120 and (tier is Summit or spend >= $500)
     propensity >= 40% and can_email is yes
     in audience "Lapsed hikers"      not in audience ("A", "B")
     journey "Welcome" entered but did not order
     @lapsed                           a saved snippet (see snippet/save), expanded where it is used

   Precedence: "and" binds tighter than "or"; brackets group. Keywords and names are not case sensitive.
     MC.query.parse(text, world)   -> { ok, rule, errors: [{ message, start, end, fix }] }   plain-language errors with a position
     MC.query.print(rule, world)   -> { text, lossy, why }      lossy is true when the rule holds something text can't carry (a saved list)
     MC.query.canon(rule)          -> the rule in the one shape both views agree on (flat groups, defaults filled)
     MC.query.same(a, b)           -> true when two rules are the same definition
     MC.query.readback(world, rule)-> { sentence, count, total, errors }   one sentence and the live count
     MC.query.sample(world, rule, n)-> { count, people: [{ idx, id, label }] }  a few real people, masked
     MC.query.vocabulary(world)    -> [{ name, label, kind, example }]   what the language knows
   Snippets (reusable fragments) are world.snippets = { ver, list: [{ id, name, text }] }, changed only by snippet/save and snippet/remove. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var Q = MC.query = MC.query || {};

  var MAX_TEXT = 4000, MAX_SNIPPET_DEPTH = 3;
  function S() { return MC.segments; }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function isGroup(x) { return !!x && typeof x === 'object' && Array.isArray(x.items); }
  function fin(x) { return typeof x === 'number' && isFinite(x); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function lc(s) { return String(s === undefined || s === null ? '' : s).toLowerCase(); }

  /* ---------------- names: the words the language uses for attributes ---------------- */
  var NAME_OVERRIDE = { lastOrderDays: 'last_order_days', visits30: 'visits_30d', sent7: 'messages_7d', prop: 'propensity', churn: 'churn_risk',
    ltv: 'predicted_ltv', bestCh: 'best_channel', bestHr: 'best_hour', engRate: 'engagement', tenureDays: 'tenure_days', topCategory: 'top_category',
    canEmail: 'can_email', canSms: 'can_sms', canPush: 'can_push', canAds: 'can_ads' };
  function snake(key) {
    var s = String(key).replace(/^respondsTo:/, 'responds_to_').replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
    return s || 'attribute';
  }
  function qnameOf(a) { return NAME_OVERRIDE[a.key] || snake(a.key); }
  var tableCache = null;
  // { byName, byKey, attrs } for the attributes the language can express (not saved lists, not event/journey/audience, which have own syntax).
  function table() {
    var list = (S() && S().ATTRS) || [];
    if (tableCache && tableCache.src === list && tableCache.n === list.length) return tableCache;
    var byName = {}, byKey = {}, names = [];
    list.forEach(function (a) {
      if (a.type === 'event' || a.type === 'journey' || a.type === 'seg' || a.type === 'list') return;
      var nm = qnameOf(a);
      byName[nm] = a; byKey[a.key] = nm; names.push(nm);
    });
    tableCache = { src: list, n: list.length, byName: byName, byKey: byKey, names: names };
    return tableCache;
  }
  var EVENT_WORDS = { ordered: 'ordered', received: 'received', opened: 'opened', clicked: 'clicked' };
  var CHANNEL_WORDS = ['email', 'sms', 'push'];
  var KEYWORDS = ['and', 'or', 'not', 'in', 'is', 'between', 'within', 'never', 'audience', 'journey', 'yes', 'no', 'true', 'false', 'days', 'day', 'ago', 'entered', 'the', 'last'];

  /* ---------------- tokenizer ---------------- */
  // { t: 'word'|'num'|'str'|'sym'|'end', v, s, e, money?, pct? }
  function tokenize(text) {
    var out = [], i = 0, n = text.length, m;
    while (i < n) {
      var c = text.charAt(i);
      if (/\s/.test(c)) { i++; continue; }
      if (c === '"' || c === '\'' || c === '“' || c === '‘') {
        var close = c === '“' ? '”' : (c === '‘' ? '’' : c), j = i + 1;
        while (j < n && text.charAt(j) !== close) j++;
        if (j >= n) return { error: { message: 'A quote was opened but never closed. Put the closing ' + close + ' after the name.', start: i, end: n } };
        out.push({ t: 'str', v: text.slice(i + 1, j), s: i, e: j + 1 });
        i = j + 1; continue;
      }
      if ((m = /^(>=|<=|!=|<>|≥|≤|==|=|>|<|\(|\)|,)/.exec(text.slice(i, i + 2)))) {
        var sym = m[1] === '≥' ? '>=' : m[1] === '≤' ? '<=' : m[1] === '<>' ? '!=' : m[1] === '==' ? '=' : m[1];
        out.push({ t: 'sym', v: sym, s: i, e: i + m[1].length }); i += m[1].length; continue;
      }
      if ((m = /^\$?-?\d+(?:,\d{3})*(?:\.\d+)?%?/.exec(text.slice(i))) && (/\d/.test(c) || ((c === '$' || c === '-') && /\d/.test(text.charAt(i + 1))))) {
        var raw = m[0], money = raw.charAt(0) === '$', pct = raw.charAt(raw.length - 1) === '%';
        var num = parseFloat(raw.replace(/[$,%]/g, '').replace(/,/g, ''));
        out.push({ t: 'num', v: num, s: i, e: i + raw.length, money: money, pct: pct, raw: raw });
        i += raw.length; continue;
      }
      if ((m = /^@?[A-Za-z_][A-Za-z0-9_.\-]*/.exec(text.slice(i)))) {
        out.push({ t: 'word', v: m[0], s: i, e: i + m[0].length }); i += m[0].length; continue;
      }
      return { error: { message: 'I can’t read “' + c + '” here. Use names, numbers, brackets, and words like and, or, not.', start: i, end: i + 1 } };
    }
    out.push({ t: 'end', v: '', s: n, e: n });
    return { tokens: out };
  }

  /* ---------------- helpers for plain-language errors ---------------- */
  function PErr(message, tok, fix, endTok) { var e = new Error(message); e.pq = true; e.start = tok ? tok.s : 0; e.end = endTok ? endTok.e : (tok ? tok.e : 0); e.fix = fix || null; return e; }
  function lev(a, b) {
    var m = a.length, n = b.length, d = [], i, j;
    if (Math.abs(m - n) > 3) return 9;
    for (i = 0; i <= m; i++) { d[i] = [i]; }
    for (j = 1; j <= n; j++) d[0][j] = j;
    for (i = 1; i <= m; i++) for (j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
    return d[m][n];
  }
  function closest(word, list) {
    var w = lc(word), best = null, bd = 99;
    list.forEach(function (x) { var d = lev(w, lc(x)); if (d < bd) { bd = d; best = x; } });
    return bd <= Math.max(2, Math.floor(w.length / 3)) ? best : null;
  }
  function listWords(arr, max) {
    var a = arr.slice(0, max || 8), t = a.join(', ');
    return arr.length > a.length ? t + ' and ' + (arr.length - a.length) + ' more' : t;
  }

  /* ---------------- values: what the world offers for categories, audiences, journeys ---------------- */
  function valuesOf(a) { return (a.values || []).map(function (v) { return { value: String(v.value), label: String(v.label !== undefined ? v.label : v.value) }; }); }
  function resolveValue(a, tok, nm) {
    var raw = String(tok.t === 'num' ? tok.raw : tok.v), L = lc(raw), vals = valuesOf(a), k;
    for (k = 0; k < vals.length; k++) if (lc(vals[k].value) === L) return vals[k].value;
    for (k = 0; k < vals.length; k++) if (lc(vals[k].label) === L) return vals[k].value;
    var near = closest(raw, vals.map(function (v) { return v.label; }));
    throw PErr('“' + raw + '” isn’t a ' + (a.label ? lc(a.label) : nm) + ' I know.' + (near ? ' Did you mean “' + near + '”?' : '') + ' Pick from: ' + listWords(vals.map(function (v) { return v.label; })) + '.', tok, near ? { replace: near } : null);
  }
  function segmentsOf(world) { var s = world && world.segments; return s && s.order ? s.order.map(function (id) { return s.byId[id]; }).filter(Boolean) : []; }
  function resolveSegment(world, tok) {
    var L = lc(tok.v), all = segmentsOf(world), hits = all.filter(function (s) { return lc(s.id) === L || lc(s.name) === L; });
    if (hits.length === 1) return hits[0].id;
    if (hits.length > 1) throw PErr('More than one audience is called “' + tok.v + '”. Use its id (' + hits.map(function (s) { return s.id; }).join(' or ') + ').', tok);
    var near = closest(tok.v, all.map(function (s) { return s.name; }));
    throw PErr('There is no audience called “' + tok.v + '”.' + (near ? ' Did you mean “' + near + '”?' : (all.length ? ' Audiences you have: ' + listWords(all.map(function (s) { return s.name; })) + '.' : ' Create the audience first.')), tok, near ? { replace: '"' + near + '"' } : null);
  }
  function campaignsOf(world) { var c = world && world.campaigns; return c && c.order ? c.order.map(function (id) { return c.byId[id]; }).filter(Boolean) : []; }
  function resolveCampaign(world, tok) {
    var L = lc(tok.v), all = campaignsOf(world), hits = all.filter(function (c) { return lc(c.id) === L || lc(c.name) === L; });
    if (hits.length === 1) return hits[0].id;
    if (hits.length > 1) throw PErr('More than one campaign is called “' + tok.v + '”. Use its id (' + hits.map(function (c) { return c.id; }).join(' or ') + ').', tok);
    var near = closest(tok.v, all.map(function (c) { return c.name; }));
    throw PErr('There is no campaign or journey called “' + tok.v + '”.' + (near ? ' Did you mean “' + near + '”?' : ''), tok, near ? { replace: '"' + near + '"' } : null);
  }

  /* ---------------- parser ---------------- */
  function parseTokens(tokens, world, depth) {
    var pos = 0, T = table();
    function peek(k) { return tokens[Math.min(pos + (k || 0), tokens.length - 1)]; }
    function next() { return tokens[Math.min(pos++, tokens.length - 1)]; }
    function isWord(tok, w) { return tok.t === 'word' && lc(tok.v) === w; }
    function isSym(tok, v) { return tok.t === 'sym' && tok.v === v; }
    function takeWord(w) { if (isWord(peek(), w)) { next(); return true; } return false; }
    function dayWord() { if (isWord(peek(), 'days') || isWord(peek(), 'day')) next(); }

    function expr() {
      var first = andExpr(), items = [first];
      while (isWord(peek(), 'or')) {
        var orTok = next();
        if (peek().t === 'end' || isSym(peek(), ')')) throw PErr('“or” needs another condition after it.', orTok, null);
        items.push(andExpr());
      }
      return items.length === 1 ? first : { op: 'any', items: items };
    }
    function andExpr() {
      var items = [unary()];
      while (isWord(peek(), 'and')) {
        var andTok = next();
        if (peek().t === 'end' || isSym(peek(), ')')) throw PErr('“and” needs another condition after it.', andTok, null);
        items.push(unary());
      }
      return items.length === 1 ? items[0] : { op: 'all', items: items };
    }
    function unary() {
      var t = peek();
      if (t.t === 'end') throw PErr('There is nothing to read here. Start with a condition, like orders >= 2.', t, null);
      if (isSym(t, '(')) {
        next();
        if (isSym(peek(), ')')) throw PErr('These brackets are empty. Put a condition inside.', t, null, peek());
        var inner = expr();
        if (!isSym(peek(), ')')) throw PErr('A bracket was opened but never closed. Add “)” after the last condition in it.', t, null);
        next();
        return isGroup(inner) ? inner : { op: 'all', items: [inner] };
      }
      return cond();
    }

    // A category value may be several bare words ("Pacific Northwest"): take the longest run of words that names a real value.
    function valueTok(a, first) {
      if (first.t !== 'word') return first;
      var vals = valuesOf(a), best = first, parts = [first.v], k = 0, t2;
      for (;;) {
        t2 = peek(k);
        if (t2.t !== 'word' || KEYWORDS.indexOf(lc(t2.v)) >= 0) break;
        parts.push(t2.v); k++;
        var cand = parts.join(' ').toLowerCase();
        for (var q = 0; q < vals.length; q++) {
          if (lc(vals[q].label) === cand || lc(vals[q].value) === cand) { best = { t: 'word', v: parts.join(' '), s: first.s, e: t2.e, extra: k }; break; }
        }
      }
      if (best.extra) pos += best.extra;
      return best;
    }
    function numTok(forName, example) {
      var t = peek();
      if (t.t !== 'num') throw PErr('After ' + forName + ' put a number, like ' + example + '.', t.t === 'end' ? tokens[Math.max(0, pos - 1)] : t, null);
      next(); return t;
    }
    function numValue(a, nm, tok) {
      var v = tok.v;
      if (tok.money && a.unit !== '$') throw PErr('“' + nm + '” isn’t a dollar amount. Write the number without the $.', tok, { replace: String(tok.v) });
      if (tok.pct) {
        if (!a.pct) throw PErr('“' + nm + '” isn’t a percentage. Write the number without the %.', tok, { replace: String(tok.v) });
        v = Math.round(tok.v * 100) / 10000;
      } else if (a.pct && tok.v > 1) {
        throw PErr('“' + nm + '” is a percentage. Write ' + tok.v + '% (or ' + Math.round(tok.v) / 100 + ').', tok, { replace: tok.v + '%' });
      }
      return v;
    }

    function cond() {
      var t = peek(), w = t.t === 'word' ? lc(t.v) : '';
      if (t.t !== 'word') {
        if (t.t === 'num' || t.t === 'str') throw PErr('A condition starts with a name, like region or orders. “' + (t.t === 'str' ? t.v : t.raw) + '” can’t start one.', t, null);
        throw PErr('A condition can’t start with “' + t.v + '”. Start with a name, like region or orders.', t, null);
      }
      if (t.v.charAt(0) === '@') return snippetRef(t);
      if (w === 'never') { next(); return eventCond(true, false); }
      if (w === 'not') {
        next();
        var nx = peek();
        if (isWord(nx, 'in') && isWord(peek(1), 'audience')) { next(); next(); return audienceCond('notIn'); }
        if (nx.t === 'word' && EVENT_WORDS[lc(nx.v)]) return eventCond(false, true);
        if (nx.t === 'word' && T.byName[lc(nx.v)] && T.byName[lc(nx.v)].type === 'bool') { next(); return { attr: T.byName[lc(nx.v)].key, cmp: 'is', value: false }; }
        if (isWord(nx, 'journey')) { next(); return journeyCond(true); }
        throw PErr('After “not” put an activity (not ordered within 30 days), “in audience”, or a yes/no name (not can_email).', nx.t === 'end' ? t : nx, null);
      }
      if (EVENT_WORDS[w]) return eventCond(false, false);
      if (w === 'in' && isWord(peek(1), 'audience')) { next(); next(); return audienceCond('in'); }
      if (w === 'journey') { next(); return journeyCond(false); }
      var a = T.byName[w] || attrByKey(t.v);
      if (!a) {
        var near = closest(t.v, T.names.concat(Object.keys(EVENT_WORDS), ['journey']));
        throw PErr('I don’t know “' + t.v + '”.' + (near ? ' Did you mean “' + near + '”?' : ' Try a name like region, orders, spend or last_order_days.'), t, near ? { replace: near } : null);
      }
      next();
      return attrCond(a, qnameOf(a), t);
    }
    function attrByKey(k) { var l = (S() && S().ATTRS) || []; for (var i = 0; i < l.length; i++) if (l[i].key === k && T.byKey[k]) return l[i]; return null; }

    function attrCond(a, nm, nameTok) {
      var t = peek();
      if (a.type === 'bool') {
        if (isWord(t, 'is')) {
          next();
          var neg = takeWord('not'), v = peek();
          if (v.t === 'word' && /^(yes|true|no|false)$/i.test(v.v)) { next(); var yes = /^(yes|true)$/i.test(v.v); return { attr: a.key, cmp: 'is', value: neg ? !yes : yes }; }
          throw PErr('Say yes or no after “is”, like ' + nm + ' is yes.', v.t === 'end' ? t : v, null);
        }
        if (isSym(t, '=') || isSym(t, '!=')) {
          next(); var bv = peek();
          if (bv.t === 'word' && /^(yes|true|no|false)$/i.test(bv.v)) { next(); var y2 = /^(yes|true)$/i.test(bv.v); return { attr: a.key, cmp: 'is', value: isSym(t, '!=') ? !y2 : y2 }; }
          throw PErr('Say yes or no, like ' + nm + ' is yes.', bv.t === 'end' ? t : bv, null);
        }
        return { attr: a.key, cmp: 'is', value: true };
      }
      if (a.type === 'cat') {
        var op = 'in', neg2 = false;
        if (isSym(t, '=')) { next(); }
        else if (isSym(t, '!=')) { next(); neg2 = true; }
        else if (isWord(t, 'is')) { next(); neg2 = takeWord('not'); if (isWord(peek(), 'in')) next(); }
        else if (isWord(t, 'not') && isWord(peek(1), 'in')) { next(); next(); neg2 = true; }
        else if (isWord(t, 'in')) { next(); }
        else throw PErr('“' + nm + '” is a choice. Write ' + nm + ' is ' + exampleValue(a) + ', or ' + nm + ' in (' + exampleValue(a) + ', …).', t.t === 'end' ? nameTok : t, null);
        var vals = [];
        if (isSym(peek(), '(')) {
          var open = next();
          for (;;) {
            var vt = peek();
            if (vt.t === 'end' || isSym(vt, ')')) throw PErr('Put a ' + lc(a.label) + ' in the list, like ' + exampleValue(a) + '.', vt.t === 'end' ? open : vt, null);
            if (vt.t !== 'word' && vt.t !== 'str' && vt.t !== 'num') throw PErr('A list holds names separated by commas.', vt, null);
            next(); vals.push(resolveValue(a, valueTok(a, vt), nm));
            if (isSym(peek(), ',')) { next(); continue; }
            if (isSym(peek(), ')')) { next(); break; }
            throw PErr('Separate the values with commas and finish with “)”.', peek().t === 'end' ? open : peek(), null);
          }
        } else {
          var one = peek();
          if (one.t !== 'word' && one.t !== 'str' && one.t !== 'num') throw PErr('Put a ' + lc(a.label) + ' after “' + (t.v || '=') + '”, like ' + nm + ' is ' + exampleValue(a) + '.', one.t === 'end' ? tokens[Math.max(0, pos - 1)] : one, null);
          next(); vals.push(resolveValue(a, valueTok(a, one), nm));
        }
        var seen = {}, uniq = vals.filter(function (x) { if (seen[x]) return false; seen[x] = 1; return true; });
        return { attr: a.key, cmp: neg2 ? 'notIn' : op, value: uniq };
      }
      // numbers
      var cmp = null;
      if (isSym(t, '>')) cmp = 'gt'; else if (isSym(t, '>=')) cmp = 'gte'; else if (isSym(t, '<')) cmp = 'lt'; else if (isSym(t, '<=')) cmp = 'lte';
      if (cmp) {
        next();
        var nt = numTok('“' + t.v + '”', nm + ' ' + t.v + ' ' + exampleNum(a));
        return { attr: a.key, cmp: cmp, value: numValue(a, nm, nt) };
      }
      if (isSym(t, '=') || isWord(t, 'is')) {
        next();
        var et = numTok('“' + (t.v) + '”', nm + ' = ' + exampleNum(a)), ev = numValue(a, nm, et);
        return { attr: a.key, cmp: 'between', value: [ev, ev] };
      }
      if (isWord(t, 'between')) {
        next();
        var lo = numTok('“between”', nm + ' between ' + exampleNum(a) + ' and ' + exampleNum(a));
        if (!takeWord('and')) throw PErr('“between” needs two numbers joined by “and”, like ' + nm + ' between 1 and 5.', peek().t === 'end' ? lo : peek(), null);
        var hi = numTok('“and”', nm + ' between 1 and 5'), lov = numValue(a, nm, lo), hiv = numValue(a, nm, hi);
        if (lov > hiv) throw PErr('The range starts after it ends. Swap the numbers: ' + nm + ' between ' + hi.raw + ' and ' + lo.raw + '.', lo, null, hi);
        return { attr: a.key, cmp: 'between', value: [lov, hiv] };
      }
      throw PErr('“' + nm + '” is a number. Compare it with >, >=, <, <=, = or between, like ' + nm + ' >= ' + exampleNum(a) + '.', t.t === 'end' ? nameTok : t, null);
    }

    function eventCond(never, neg) {
      var vt = next(), ev = lc(vt.v), attr = S().attr('ev:' + ev);
      if (!attr) throw PErr('I don’t know the activity “' + vt.v + '”.', vt, null);
      var channel = 'any';
      if (peek().t === 'word' && (CHANNEL_WORDS.indexOf(lc(peek().v)) >= 0 || lc(peek().v) === 'any')) {
        var ct = next(); channel = lc(ct.v);
        if (!attr.channels) throw PErr('Orders don’t have a channel. Write “' + (never ? 'never ' : neg ? 'not ' : '') + 'ordered within 30 days”.', ct, null);
      }
      var o = { attr: attr.key, cmp: 'within', value: 30 };
      if (attr.channels) o.channel = channel;
      if (never) { o.cmp = 'never'; delete o.value; return o; }
      var t = peek();
      if (isWord(t, 'within') || (isWord(t, 'in') && isWord(peek(1), 'the') && isWord(peek(2), 'last'))) {
        if (isWord(t, 'in')) { next(); next(); next(); } else next();
        var n = numTok('“within”', 'within 30 days'), dd = n.v;
        if (!(dd >= 1 && dd <= 730 && Math.floor(dd) === dd)) throw PErr('Use a whole number of days from 1 to 730.', n, null);
        dayWord();
        o.cmp = neg ? 'notWithin' : 'within'; o.value = dd;
        return o;
      }
      if (isWord(t, 'between')) {
        if (neg) throw PErr('“not … between” can’t be used. Say “not ' + ev + ' within N days” instead.', t, null);
        next();
        var a1 = numTok('“between”', ev + ' between 30 and 90 days ago');
        if (!takeWord('and')) throw PErr('“between” needs two numbers joined by “and”, like ' + ev + ' between 30 and 90 days ago.', peek().t === 'end' ? a1 : peek(), null);
        var a2 = numTok('“and”', ev + ' between 30 and 90 days ago');
        if (a1.v < 0 || a1.v > a2.v) throw PErr('The range starts after it ends. Put the smaller number first.', a1, null, a2);
        dayWord(); if (isWord(peek(), 'ago')) next();
        o.cmp = 'between'; o.value = [a1.v, a2.v];
        return o;
      }
      throw PErr('Say when. For example: ' + (neg ? 'not ' : '') + ev + ' within 30 days, or never ' + ev + '.', t.t === 'end' ? vt : t, null);
    }

    function audienceCond(cmp) {
      var ids = [], t = peek();
      if (isSym(t, '(')) {
        var open = next();
        for (;;) {
          var st = peek();
          if (st.t !== 'str' && st.t !== 'word') throw PErr('Put an audience name in quotes, like in audience ("Lapsed hikers").', st.t === 'end' ? open : st, null);
          next(); ids.push(resolveSegment(world, st));
          if (isSym(peek(), ',')) { next(); continue; }
          if (isSym(peek(), ')')) { next(); break; }
          throw PErr('Separate the audiences with commas and finish with “)”.', peek().t === 'end' ? open : peek(), null);
        }
      } else {
        if (t.t !== 'str' && t.t !== 'word') throw PErr('Put the audience name in quotes, like in audience "Lapsed hikers".', t.t === 'end' ? tokens[Math.max(0, pos - 1)] : t, null);
        next(); ids.push(resolveSegment(world, t));
      }
      var seen = {};
      return { attr: 'inSegment', cmp: cmp, value: ids.filter(function (x) { if (seen[x]) return false; seen[x] = 1; return true; }) };
    }

    function journeyCond(neg) {
      var t = peek();
      if (t.t !== 'str' && t.t !== 'word') throw PErr('Put the journey name in quotes, like journey "Welcome" entered.', t.t === 'end' ? tokens[Math.max(0, pos - 1)] : t, null);
      next();
      var id = resolveCampaign(world, t);
      if (neg) { if (!takeWord('entered')) throw PErr('Write: not journey "' + t.v + '" entered… or journey "' + t.v + '" not entered.', peek(), null); return { attr: 'journey', cmp: 'notEntered', value: id }; }
      if (isWord(peek(), 'not') && isWord(peek(1), 'entered')) { next(); next(); return { attr: 'journey', cmp: 'notEntered', value: id }; }
      if (!takeWord('entered')) throw PErr('Say what they did in the journey: entered, entered but did not order, entered and ordered, or not entered.', peek().t === 'end' ? t : peek(), null);
      if (isWord(peek(), 'but') && isWord(peek(1), 'did') && isWord(peek(2), 'not') && (isWord(peek(3), 'order') || isWord(peek(3), 'ordered'))) { next(); next(); next(); next(); return { attr: 'journey', cmp: 'enteredNoOrder', value: id }; }
      if (isWord(peek(), 'and') && isWord(peek(1), 'ordered')) { next(); next(); return { attr: 'journey', cmp: 'enteredAndOrdered', value: id }; }
      return { attr: 'journey', cmp: 'entered', value: id };
    }

    function snippetRef(t) {
      var nm = lc(t.v.slice(1)), sn = snippetsOf(world).filter(function (x) { return x.name === nm; })[0];
      if (!sn) {
        var near = closest(nm, snippetsOf(world).map(function (x) { return x.name; }));
        throw PErr('There is no saved snippet called “' + t.v + '”.' + (near ? ' Did you mean “@' + near + '”?' : ''), t, near ? { replace: '@' + near } : null);
      }
      if (depth >= MAX_SNIPPET_DEPTH) throw PErr('Snippets can use other snippets only ' + MAX_SNIPPET_DEPTH + ' levels deep.', t, null);
      next();
      var r = parseText(sn.text, world, depth + 1);
      if (!r.ok) throw PErr('The snippet “' + t.v + '” has a problem: ' + r.errors[0].message, t, null);
      return r.rule;
    }
    function exampleValue(a) { var v = valuesOf(a)[0]; return v ? (/^[A-Za-z0-9_.-]+$/.test(v.label) ? v.label : '"' + v.label + '"') : 'value'; }
    function exampleNum(a) { return a.unit === '$' ? '$100' : a.pct ? '40%' : a.key === 'bestHr' ? '18' : '2'; }

    var tree = expr();
    if (peek().t !== 'end') {
      var extra = peek();
      if (isSym(extra, ')')) throw PErr('There is a closing bracket with no opening one before it.', extra, null);
      throw PErr('I didn’t expect “' + (extra.t === 'str' ? extra.v : (extra.raw || extra.v)) + '” here. Join conditions with “and” or “or”.', extra, null);
    }
    return isGroup(tree) ? tree : { op: 'all', items: [tree] };
  }

  function parseText(text, world, depth) {
    text = String(text === undefined || text === null ? '' : text);
    if (text.length > MAX_TEXT) return { ok: false, rule: null, errors: [{ message: 'That query is too long. Keep it under ' + MAX_TEXT + ' characters.', start: 0, end: 0, fix: null }] };
    if (!text.trim()) return { ok: true, rule: { op: 'all', items: [] }, errors: [], empty: true };
    if (!S() || !S().ATTRS || !S().ATTRS.length) return { ok: false, rule: null, errors: [{ message: 'The audience engine is still loading.', start: 0, end: 0, fix: null }] };
    var tk = tokenize(text);
    if (tk.error) return { ok: false, rule: null, errors: [{ message: tk.error.message, start: tk.error.start, end: tk.error.end, fix: null }] };
    var rule;
    try { rule = parseTokens(tk.tokens, world, depth || 0); }
    catch (e) {
      if (!e || !e.pq) throw e;
      return { ok: false, rule: null, errors: [{ message: e.message, start: e.start, end: e.end, fix: e.fix }] };
    }
    rule = canon(rule);
    var errs = S().validate(rule);
    if (errs.length) return { ok: false, rule: null, errors: errs.map(function (m) { return { message: m, start: 0, end: 0, fix: null }; }) };
    return { ok: true, rule: rule, errors: [] };
  }
  Q.parse = function (text, world) { return parseText(text, world, 0); };

  /* ---------------- canonical form ---------------- */
  // The one shape both views agree on: flat groups (a group inside a group of the same kind, or holding one item, is lifted), event
  // conditions with their channel filled, "never" without a window, and category lists without repeats.
  function canonCond(c) {
    var o = clone(c), a = S() && S().attr ? S().attr(o.attr) : null;
    if (a && a.type === 'event') {
      if (a.channels && !o.channel) o.channel = 'any';
      if (!a.channels) delete o.channel;
      if (o.cmp === 'never') delete o.value;
    }
    if (a && a.type === 'cat' && Array.isArray(o.value)) { var seen = {}; o.value = o.value.filter(function (x) { if (seen[x]) return false; seen[x] = 1; return true; }); }
    return o;
  }
  function canonNode(g) {
    var items = [];
    g.items.forEach(function (x) {
      if (isGroup(x)) {
        var c = canonNode(x);
        if (!c.items.length) return;
        if (c.items.length === 1) items.push(c.items[0]);
        else if (c.op === g.op) c.items.forEach(function (y) { items.push(y); });
        else items.push(c);
      } else items.push(canonCond(x));
    });
    return { op: g.op === 'any' ? 'any' : 'all', items: items };
  }
  function canon(rule) { return canonNode(isGroup(rule) ? rule : { op: 'all', items: [] }); }
  Q.canon = canon;
  Q.same = function (a, b) { return JSON.stringify(canon(a)) === JSON.stringify(canon(b)); };

  /* ---------------- printer ---------------- */
  function quoteIf(s) { return /^[A-Za-z0-9_.-]+$/.test(s) && !/^(and|or|not|in|is|between|within|never|yes|no|true|false)$/i.test(s) && !/^[0-9.-]/.test(s) ? s : '"' + String(s).replace(/"/g, '') + '"'; }
  function numText(a, v) {
    if (a.unit === '$') return '$' + String(Math.round(v * 100) / 100);
    if (a.pct) return String(Math.round(v * 10000) / 100) + '%';
    return String(Math.round(v * 10000) / 10000);
  }
  function segName(world, id) { var s = world && world.segments && world.segments.byId[id]; return s ? s.name : id; }
  function campName(world, id) { var c = world && world.campaigns && world.campaigns.byId[id]; return c ? c.name : id; }
  function condText(c, world, notes) {
    var a = S().attr(c.attr);
    if (!a) { notes.lossy = true; notes.why = 'It uses something this version doesn’t know (' + c.attr + ').'; return '/* unknown ' + c.attr + ' */'; }
    if (a.type === 'list') { notes.lossy = true; notes.why = 'It uses a saved list, which has no text form. Edit it in the builder.'; return '/* saved list */'; }
    if (a.type === 'event') {
      var ev = a.event, ch = a.channels && c.channel && c.channel !== 'any' ? ' ' + c.channel : '';
      if (c.cmp === 'never') return 'never ' + ev + ch;
      if (c.cmp === 'within') return ev + ch + ' within ' + c.value + (c.value === 1 ? ' day' : ' days');
      if (c.cmp === 'notWithin') return 'not ' + ev + ch + ' within ' + c.value + (c.value === 1 ? ' day' : ' days');
      return ev + ch + ' between ' + c.value[0] + ' and ' + c.value[1] + ' days ago';
    }
    if (a.type === 'journey') {
      var jn = '"' + String(campName(world, c.value)).replace(/"/g, '') + '"';
      return 'journey ' + jn + ' ' + ({ entered: 'entered', enteredNoOrder: 'entered but did not order', enteredAndOrdered: 'entered and ordered', notEntered: 'not entered' }[c.cmp] || 'entered');
    }
    if (a.type === 'seg') {
      var names = (c.value || []).map(function (id) { return '"' + String(segName(world, id)).replace(/"/g, '') + '"'; });
      return (c.cmp === 'notIn' ? 'not in audience ' : 'in audience ') + (names.length === 1 ? names[0] : '(' + names.join(', ') + ')');
    }
    var nm = table().byKey[a.key] || qnameOf(a);
    if (a.type === 'bool') return nm + ' is ' + (c.value === false ? 'no' : 'yes');
    if (a.type === 'cat') {
      var labs = (c.value || []).map(function (v) { var m = valuesOf(a).filter(function (x) { return x.value === v; })[0]; return quoteIf(m ? m.label : v); });
      if (labs.length === 1) return nm + (c.cmp === 'notIn' ? ' is not ' : ' is ') + labs[0];
      return nm + (c.cmp === 'notIn' ? ' not in (' : ' in (') + labs.join(', ') + ')';
    }
    var sym = { gt: '>', gte: '>=', lt: '<', lte: '<=' }[c.cmp];
    if (c.cmp === 'between') return c.value[0] === c.value[1] ? nm + ' = ' + numText(a, c.value[0]) : nm + ' between ' + numText(a, c.value[0]) + ' and ' + numText(a, c.value[1]);
    return nm + ' ' + sym + ' ' + numText(a, c.value);
  }
  function nodeText(g, world, notes, top) {
    var parts = g.items.map(function (x) {
      return isGroup(x) ? '(' + nodeText(x, world, notes, false) + ')' : condText(x, world, notes);
    });
    return parts.join(top ? '\n' + (g.op === 'any' ? 'or ' : 'and ') : (g.op === 'any' ? ' or ' : ' and '));
  }
  // The text form of a rule. The first line of a top-level list is bare; later lines start with the joining word.
  Q.print = function (rule, world) {
    var c = canon(rule), notes = { lossy: false, why: null };
    if (!c.items.length) return { text: '', lossy: false, why: null };
    var text;
    if (c.op === 'any') text = nodeText(c, world, notes, true);
    else text = nodeText(c, world, notes, true);
    return { text: text, lossy: notes.lossy, why: notes.why };
  };

  /* ---------------- readback and samples ---------------- */
  Q.readback = function (world, rule) {
    var r = canon(rule), errors = S().validate(r);
    if (errors.length) return { sentence: '', count: null, total: world && world.profiles ? world.profiles.n : 0, errors: errors };
    var total = world && world.profiles ? world.profiles.n : 0;
    if (!r.items.length) return { sentence: 'Everyone: all ' + total + ' people.', count: total, total: total, errors: [] };
    var d = S().describe(r, world), count = S().evaluate(world, r).count;
    // "Last order more than 120 days ago and ..." -> "People whose last order more than…" reads badly; keep the description as the clause list.
    var sentence = 'People matching: ' + d.charAt(0).toLowerCase() + d.slice(1) + '. That is ' + count + (count === 1 ? ' person' : ' people') + ' of ' + total + '.';
    return { sentence: sentence, count: count, total: total, errors: [], describe: d };
  };
  function maskedLabel(world, i) {
    var P = world.profiles, nm = String(P.name[i] || '');
    if (MC.profile && MC.profile.displayName) return MC.profile.displayName(world, i);
    return /@/.test(nm) ? nm.charAt(0) + '•••' : (nm || P.id[i]);
  }
  Q.sample = function (world, rule, n) {
    var r = canon(rule), out = { count: 0, people: [] };
    if (S().validate(r).length) return out;
    var ev = S().evaluate(world, r), want = Math.min(n || 6, ev.count), seen = 0, next = 0, pick = 0, P = world.profiles;
    out.count = ev.count;
    for (var i = 0; i < P.n && pick < want; i++) {
      if (!ev.bits[i]) continue;
      if (seen === next) { out.people.push({ idx: i, id: P.id[i], label: maskedLabel(world, i) }); pick++; next = Math.floor(pick * ev.count / want); }
      seen++;
    }
    return out;
  };
  Q.vocabulary = function (world) {
    var T = table(), out = [];
    T.names.forEach(function (nm) {
      var a = T.byName[nm], ex;
      if (a.type === 'bool') ex = nm + ' is yes';
      else if (a.type === 'cat') { var v = valuesOf(a)[0]; ex = nm + ' is ' + (v ? quoteIf(v.label) : 'value'); }
      else ex = nm + ' >= ' + (a.unit === '$' ? '$100' : a.pct ? '40%' : '2');
      out.push({ name: nm, label: a.label, kind: a.type === 'num' ? 'number' : a.type === 'cat' ? 'choice' : 'yes/no', example: ex });
    });
    [['ordered', 'ordered within 30 days'], ['received', 'received email within 7 days'], ['opened', 'not opened email within 14 days'], ['clicked', 'never clicked sms']].forEach(function (x) {
      out.push({ name: x[0], label: 'Activity', kind: 'activity', example: x[1] });
    });
    out.push({ name: 'in audience', label: 'Other audiences', kind: 'audience', example: 'not in audience "Lapsed"' });
    out.push({ name: 'journey', label: 'Journeys', kind: 'journey', example: 'journey "Welcome" entered but did not order' });
    return out;
  };
  Q.NAMES = function () { return table().names.slice(); };
  Q.nameOf = function (key) { return table().byKey[key] || null; };

  /* ---------------- snippets (reusable fragments) ---------------- */
  function snippetsOf(world) { return (world && world.snippets && world.snippets.list) || []; }
  Q.snippets = snippetsOf;
  var NAME_RE = /^[a-z][a-z0-9_]{0,29}$/;
  Q.SNIPPET_NAME_RE = NAME_RE;
  function defineActions() {
    var C = MC.catalog;
    if (!C || !C.define || C.get('snippet/save')) return;
    function snipErr(world, p) {
      if (!isObj(p)) return 'Missing snippet details.';
      if (typeof p.name !== 'string' || !NAME_RE.test(p.name)) return 'Name a snippet with lowercase letters, numbers and underscores (up to 30), like lapsed_hikers.';
      if (typeof p.text !== 'string' || !p.text.trim()) return 'Write the condition the snippet stands for.';
      if (p.text.length > 600) return 'Snippets are limited to 600 characters.';
      if (p.text.indexOf('@' + p.name) >= 0) return 'A snippet can’t use itself.';
      var r = Q.parse(p.text, world);
      return r.ok ? null : 'That text doesn’t read as a query: ' + r.errors[0].message;
    }
    C.define('snippet/save', {
      by: ['user'], label: 'Save snippet',
      entity: function () { return null; },
      validate: snipErr,
      reduce: function (world, p, ctx) {
        var cur = world.snippets || { ver: 0, list: [] }, list = cur.list.filter(function (x) { return x.name !== p.name; });
        list.push({ id: p.name, name: p.name, text: p.text.trim(), note: typeof p.note === 'string' ? p.note.slice(0, 120) : '', tick: ctx.tick });
        list.sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
        world.snippets = { ver: (cur.ver || 0) + 1, list: list };
      },
      inverse: function (world, p) {
        var was = snippetsOf(world).filter(function (x) { return x.name === p.name; })[0];
        return was ? [{ type: 'snippet/save', payload: { name: was.name, text: was.text, note: was.note || '' } }] : [{ type: 'snippet/remove', payload: { name: p.name } }];
      },
      describe: function (world, p) { return 'You saved the query snippet @' + (p && p.name); }
    });
    C.define('snippet/remove', {
      by: ['user'], label: 'Remove snippet',
      entity: function () { return null; },
      validate: function (world, p) { return snippetsOf(world).some(function (x) { return x.name === (p && p.name); }) ? null : 'That snippet no longer exists.'; },
      reduce: function (world, p) {
        var cur = world.snippets;
        world.snippets = { ver: (cur.ver || 0) + 1, list: cur.list.filter(function (x) { return x.name !== p.name; }) };
      },
      inverse: function (world, p) {
        var was = snippetsOf(world).filter(function (x) { return x.name === p.name; })[0];
        return was ? [{ type: 'snippet/save', payload: { name: was.name, text: was.text, note: was.note || '' } }] : [];
      },
      describe: function (world, p) { return 'You removed the query snippet @' + (p && p.name); }
    });
  }
  Q.defineActions = defineActions;
  defineActions();
})();
