/* Marketing Cloud - MC.cbrief: the campaign brief written from one sentence (P9-D, M-5 / G-6). Owner role: Campaign Manager.
   Pure functions of the text and the world passed in (no store, no clock, no randomness; "today" is world.meta.tick). It never changes
   state: the planner page shows what was understood, the person checks it, and creating the draft is the logged action.
     MC.cbrief.parse(text, world)      -> { patch, said:[plain phrases], question|null, any }
     MC.cbrief.defaults(world)         -> a blank brief (kind first, holdout, rollout)
     MC.cbrief.weekend(day, which)     -> { start, end } of the coming (or next) weekend, from a sim day
     MC.cbrief.extras(brief, world)    -> the follow-up actions a created draft needs: send kind, holdout, rollout (all logged catalog actions)
     MC.cbrief.kindsText(kind)         -> the plain sentence of what the answer changes */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var B = MC.cbrief = MC.cbrief || {};

  function num(x) { return typeof x === 'number' && isFinite(x); }
  function dayNow(w) { return w && w.meta && num(w.meta.tick) ? Math.floor(w.meta.tick / 24) : 0; }
  // 0 = Sunday, as the dates in the screens are shown.
  function dow(day) {
    try { if (MC.time && MC.time.displayCalendar) return MC.time.displayCalendar(day).dow; } catch (e) { /* fall through */ }
    return MC.time.dowOfDay(day);
  }
  function dayName(day) { try { return MC.time.dayLabel(day, { style: 'medium' }); } catch (e) { return 'day ' + day; } }
  function listText(a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }

  var WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fourteen: 14 };
  var SEND_KINDS = {
    oneoff: 'One send, with a held-out group to measure it.',
    recurring: 'Repeats on a schedule; each send keeps the holdout.',
    event: 'Sent when someone does something, like leaving a cart.',
    transactional: 'An order or shipping message: no caps, no offer, no holdout.'
  };
  B.kindsText = function (k) { return SEND_KINDS[k] || SEND_KINDS.oneoff; };

  // The coming weekend (Saturday through Sunday night) as a start day and an end day that is the Monday after, the way the dates are stored.
  B.weekend = function (today, which) {
    var d = today + 1, i = 0;                              // the earliest start is tomorrow
    while (dow(d) !== 6 && i < 14) { d++; i++; }           // the next Saturday
    if (which === 'next') d += 7;
    return { start: d, end: d + 2 };
  };

  B.defaults = function (w) {
    var t = dayNow(w), hold = w && w.guardrails && num(w.guardrails.holdoutPct) ? w.guardrails.holdoutPct : 5;
    return {
      name: '', goal: { type: 'revenue', target: 20000 }, productFocus: null, segmentId: null, budget: 5000,
      startDay: t + 2, endDay: t + 16, channels: ['email', 'push', 'social'], tone: 'practical', offer: 'none', notes: '',
      sendKind: 'oneoff', holdoutPct: hold, holdoutReason: '', rollout: null, objective: 'sales'
    };
  };

  function money(s, unit) {
    var v = parseFloat(String(s).replace(/,/g, ''));
    if (!isFinite(v)) return null;
    if (/^k/i.test(unit || '')) v *= 1000; else if (/^m/i.test(unit || '')) v *= 1000000;
    return Math.round(v);
  }

  /* Round 5 (finding 5): "until Dec 18", "ends Friday", "through tomorrow" are the end of the run. Returns the day number of the last day of the run. */
  var MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }, DOWN = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function untilDay(t, today) {
    var m = /\b(?:until|till|through|thru|by|ends?(?: on)?|ending(?: on)?|up to)\s+(?:the\s+)?(?:(tonight|tomorrow)|(?:(mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)[a-z]*)|((jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?)|(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?((jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*))\b/.exec(t);
    if (!m) return null;
    if (m[1]) return { day: m[1] === 'tonight' ? today : today + 1, say: m[1] };
    if (m[2]) { var want = DOWN[m[2].slice(0, 3)], d = today + 1, i = 0; while (dow(d) !== want && i < 8) { d++; i++; } return { day: d, say: dayName(d) }; }
    var mon = m[4] ? MONTHS[m[4]] : MONTHS[m[8]], dd = parseInt(m[5] || m[6], 10);
    if (!mon || !dd || dd > 31) return null;
    var cal = null; try { cal = MC.time.displayCalendar(today); } catch (e) { cal = null; }
    var y = cal && cal.y ? cal.y : 2026, tries = [y, y + 1], day = null;
    for (var k = 0; k < tries.length; k++) { var v = null; try { v = MC.time.dayOfYmd(tries[k] + '-' + pad2(mon) + '-' + pad2(dd)); } catch (e2) { v = null; } if (typeof v === 'number' && v >= today) { day = v; break; } }
    return day === null ? null : { day: day, say: dayName(day) };
  }
  // what the sentence is about, in the person's words ("gifts", "boots"): the copy follows it when no single product is named
  var FOCUS = [[/\bgift(?:s| guide| givers?| cards?)?\b/, 'gifts'], [/\b(?:boots?|footwear)\b/, 'boots'], [/\b(?:jackets?|coats?|parkas?)\b/, 'jackets'], [/\b(?:layers?|base layers?|fleece)\b/, 'layers'], [/\b(?:tents?|sleeping bags?|camp(?:ing)? (?:gear|kit))\b/, 'camp gear'], [/\b(?:running|trail running|runners?)\b/, 'running gear'], [/\b(?:climbing)\b/, 'climbing gear'], [/\b(?:packs?|daypacks?|backpacks?)\b/, 'packs'], [/\bnew arrivals?\b/, 'new arrivals']];

  // offerGuard(world, pct, productId?) -> { ok, tier, exact, afterPct, floorPct, deepest }: does "pct% off" keep the margin above the workspace floor?
  // deepest = the biggest whole percent that does. Without the offers module (or a world) 25% is the limit, the deepest depth the plan models.
  B.offerGuard = function (w, pct, productId) {
    var O = MC.offers, spec = { type: 'percent', value: pct };
    if (!O || !O.guardrail || !w || !w.catalog) { var okf = pct <= 25; return { ok: okf, tier: pct < 20 ? 'pct15' : 'pct25', exact: pct === 15 || pct === 25, afterPct: okf ? 30 : 0, floorPct: 30, deepest: 25 }; }
    var g = O.guardrail(w, spec, productId), deepest = 0;
    for (var n = 1; n <= 99; n++) { if (O.guardrail(w, { type: 'percent', value: n }, productId).ok) deepest = n; else break; }
    return { ok: g.ok, tier: O.enumFor ? O.enumFor(spec) : (pct < 20 ? 'pct15' : 'pct25'), exact: O.exact ? O.exact(spec) : (pct === 15 || pct === 25), afterPct: g.afterPct, floorPct: g.floorPct, deepest: deepest };
  };

  B.parse = function (text, w) {
    var raw = String(text || '').trim().slice(0, 300), t = raw.toLowerCase(), today = dayNow(w), p = {}, said = [], q = null;
    if (!raw) return { patch: {}, said: [], question: 'Tell me what you want to run, for example “a weekend sale by email and text, $4k”.', any: false };

    /* what kind of send */
    var kind = null;
    if (/\b(order confirmation|shipping (notice|update|email)|receipt|password reset|transactional|delivery notice)\b/.test(t)) kind = 'transactional';
    else if (/\b(every|each) (day|week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|\b(weekly|monthly|daily|recurring)\b/.test(t)) kind = 'recurring';
    else if (/\b(when (someone|a customer|they|people)|after (someone|they|a customer)|abandon|triggered|as soon as)\b/.test(t)) kind = 'event';
    if (kind) { p.sendKind = kind; said.push(kind === 'transactional' ? 'a transactional message' : kind === 'recurring' ? 'a recurring send' : 'triggered by an event'); }
    else { p.sendKind = 'oneoff'; said.push('a one-off send'); }

    /* channels */
    var chs = [];
    if (/\be-?mail\b|newsletter/.test(t)) chs.push('email');
    if (/\bsms\b|\btext(s| message)?s?\b|\btexting\b/.test(t)) chs.push('sms');
    if (/\bpush\b|notification/.test(t)) chs.push('push');
    if (/\bsocial\b|instagram|facebook|tiktok|meta ads/.test(t)) chs.push('social');
    if (/\bweb ads?\b|\bsearch ads?\b|\bgoogle ads?\b|\bdisplay ads?\b/.test(t)) chs.push('web');
    if (chs.length) {
      var all = (MC.CH && MC.CH.ALL) || ['email', 'sms', 'push', 'social', 'web'];
      p.channels = all.filter(function (c) { return chs.indexOf(c) >= 0; });
      said.push(listText(p.channels.map(function (c) { return (MC.CH && MC.CH.LABEL && MC.CH.LABEL[c]) || c; })));
    }

    /* goal and money: "$4k" is the budget unless it follows goal words */
    var gm = /(?:goal|target|make|earn|bring in|reach|aim for|sell)[^$0-9]{0,16}\$\s?([\d,.]+)\s?(k|m)?\b/.exec(t);
    var amounts = [], re = /\$\s?([\d,.]+)\s?(k|m)?\b/g, m;
    while ((m = re.exec(t))) amounts.push({ v: money(m[1], m[2]), at: m.index });
    var goalAmt = gm ? money(gm[1], gm[2]) : null, budget = null;
    amounts.forEach(function (a) { if (a.v && a.v !== goalAmt && budget === null) budget = a.v; });
    if (budget !== null) { p.budget = budget; said.push('a $' + budget.toLocaleString('en-US') + ' budget'); }
    var goalType = /\b(win back|win-back|lapsed|come back|reactivat|re-engag)/.test(t) ? 'reactivation' : /\b(launch|new product|new arrival|announce)/.test(t) ? 'launch' : /\b(signups?|orders?|conversions?)\b/.test(t) && !/\bsale\b/.test(t) ? 'conversions' : /\b(sale|revenue|sell|promo|discount|offer|holiday|black friday|cyber)\b/.test(t) ? 'revenue' : null;
    if (goalType) {
      var tgt = goalType === 'revenue' ? (goalAmt || 25000) : goalType === 'reactivation' ? 400 : goalType === 'launch' ? 600 : 300;
      p.goal = { type: goalType, target: goalType === 'revenue' ? tgt : tgt };
      said.push('a ' + goalType + ' goal');
    }

    /* offer (Round 6): any "N% off" is an offer when it fits the margin guardrail (MC.offers.guardrail: the margin after the discount stays above the
       workspace floor). The plan can model free shipping, a free gift, 15% and 25% off; any other depth is planned at the nearest of them and the
       sentence says so. A depth past the guardrail is not set: the one question names the deepest that fits. "15% holdout" is never an offer. */
    var offerQ = null, om = /\b(\d{1,2}(?:\.\d)?) ?(?:%|percent|per ?cent) ?(?:off|discount|sale|promo(?:tion)?)\b/.exec(t) || /\b(?:discount|save|saving|savings|markdown)s? (?:of |by |up to )?(\d{1,2}(?:\.\d)?) ?(?:%|percent|per ?cent)/.exec(t);
    var pctN = om ? parseFloat(om[1]) : 0, TIER = { pct15: '15% off', pct25: '25% off' };
    if (pctN >= 1 && pctN <= 99 && p.sendKind !== 'transactional') {
      var g = B.offerGuard(w, pctN, p.productFocus || null);
      if (g.ok) {
        p.offer = g.tier; p.offerPct = pctN;
        said.push(pctN + '% off' + (g.exact ? '' : ' (planned as ' + TIER[g.tier] + ', the nearest depth it can model)'));
      } else {
        offerQ = pctN + '% off takes the margin to ' + g.afterPct + '%, below your ' + g.floorPct + '% floor. ' + (g.deepest ? 'Up to ' + g.deepest + '% off fits. Use that?' : 'No percent off fits; free shipping does.');
        p.offerGuard = { asked: pctN, deepest: g.deepest, afterPct: g.afterPct, floorPct: g.floorPct };
      }
    } else if (/free shipping|freeship/.test(t)) p.offer = 'freeship';
    else if (/free gift|gift with/.test(t)) p.offer = 'gift';
    if (p.offer && !p.offerPct && p.sendKind !== 'transactional') said.push({ freeship: 'free shipping', gift: 'a free gift' }[p.offer]);

    /* product focus and audience by name */
    var prods = (MC.data && MC.data.PRODUCTS) || [];
    for (var i = 0; i < prods.length; i++) { var pn = String(prods[i].name || '').toLowerCase(); if (pn && t.indexOf(pn) >= 0) { p.productFocus = prods[i].id; said.push(prods[i].name); break; } }
    var segs = w && w.segments ? w.segments.order.map(function (id) { return w.segments.byId[id]; }).filter(Boolean) : [];
    var segHit = null;
    segs.forEach(function (s) { var sn = String(s.name || '').toLowerCase(); if (!segHit && sn.length > 3 && t.indexOf(sn) >= 0) segHit = s; });
    if (!segHit && /\blapsed\b/.test(t)) segs.forEach(function (s) { if (!segHit && /lapsed/i.test(s.name)) segHit = s; });
    if (segHit) { p.segmentId = segHit.id; said.push('to ' + segHit.name); }

    /* dates: a weekend, "for two weeks", "tomorrow", "next week" */
    var dates = null, wk = /\b(this|next|the) weekend\b|\bweekend\b/.exec(t), len = /\bfor (a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fourteen|\d+) (day|days|week|weeks)\b|\b(a|an|one|two|three|four|five|six|seven|\d+)[- ](day|week)s?\b/.exec(t);
    if (wk && p.sendKind !== 'event') { var ww = B.weekend(today, /\bnext weekend\b/.test(t) ? 'next' : 'this'); dates = { startDay: ww.start, endDay: ww.end }; said.push('Saturday and Sunday (' + dayName(ww.start) + ' to ' + dayName(ww.start + 1) + ')'); }
    else if (len) {
      var n = len[1] || len[3], unit = len[2] || len[4], k = WORDS[n] || parseInt(n, 10) || 1, days = /^week/.test(unit) ? k * 7 : k;
      var start = today + 2, nd = today + 1;
      if (/\btomorrow\b/.test(t)) start = today + 1;
      else if (/\bnext week\b/.test(t)) { while (dow(nd) !== 1 && nd < today + 9) nd++; start = nd; }
      dates = { startDay: start, endDay: start + Math.max(1, days) }; said.push(k + ' ' + (k === 1 ? unit.replace(/s$/, '') : unit.replace(/s?$/, 's')) + ' from ' + dayName(start));
    } else if (/\btomorrow\b/.test(t)) { dates = { startDay: today + 1, endDay: today + 2 }; said.push('tomorrow'); }
    var until = p.sendKind !== 'event' ? untilDay(t, today) : null;
    if (until && !wk) {
      var st = dates ? dates.startDay : Math.min(today + 2, until.day), en = until.day;   /* the planner's end day is the last day of the run */
      if (st < today + 1) st = today + 1;
      if (en < st) { st = Math.max(today + 1, en); }
      dates = { startDay: st, endDay: en }; said.push('ends ' + (until.say || dayName(until.day)));
    }
    if (dates) { p.startDay = dates.startDay; p.endDay = dates.endDay; }
    if (!p.productFocus) { for (var fi = 0; fi < FOCUS.length; fi++) if (FOCUS[fi][0].test(t)) { p.focus = FOCUS[fi][1]; said.push('about ' + p.focus); break; } }

    /* holdout and rollout */
    var hm = /(\d{1,2}) ?% (holdout|held out|hold ?back|control)/.exec(t) || /(holdout|held out|control group) (?:of )?(\d{1,2}) ?%/.exec(t);
    if (hm) { p.holdoutPct = parseInt(hm[1].match(/\d/) ? hm[1] : hm[2], 10); said.push(p.holdoutPct + '% held out'); }
    if (/\bno (holdout|control)\b|\bwithout a holdout\b/.test(t)) { p.holdoutPct = 0; said.push('no holdout (say why below)'); }
    var rm = /(?:start|begin|roll ?out|stage|first)[^%0-9]{0,24}(10|20|25|50) ?%/.exec(t) || /(10|20|25|50) ?% first/.exec(t);
    if (rm) { p.rollout = { pct: parseInt(rm[1], 10), hours: 24 }; said.push('a staged start with ' + rm[1] + '%'); }

    /* the name: the opening phrase, before the details start */
    var nm = raw.replace(/^(plan|run|send|start|launch|create|draft|do)\s+(me\s+)?(a|an|the)?\s*/i, '').split(/\s+(?:with|to|for|via|by|on|over|across|using|through|at)\s+|[,.;]|\s+\$/i)[0].trim().split(/\s+/).slice(0, 5).join(' ');
    nm = nm.replace(/\b(this|next) weekend\b/i, '').replace(/\s+/g, ' ').trim();
    if (/^(?:(?:e-?mails?|sms|texts?|push(?: notifications?)?|social|and|&|or|by|via|a|an|the|campaign|send|blast|message)\s*)+$/i.test(nm)) {   /* the opening words only named channels: name it by what it is about */
      var base = p.focus ? p.focus.charAt(0).toUpperCase() + p.focus.slice(1) : (p.offer === 'freeship' ? 'Free shipping' : p.offer ? 'Offer' : ''), seg0 = p.segmentId && w && w.segments && w.segments.byId[p.segmentId];
      nm = base ? base + ' campaign' : (seg0 ? seg0.name : '');
    }
    if (nm.length >= 3) p.name = nm.charAt(0).toUpperCase() + nm.slice(1);

    /* one question, only for what the sentence could not say and the plan cannot guess */
    if (offerQ) q = offerQ;
    else if (p.sendKind !== 'transactional' && p.budget === undefined) q = 'What budget should this stay within?';
    else if (!p.channels) q = 'Which channels should it use: email, text, push, social or web ads?';
    return { patch: p, said: said, question: q, any: Object.keys(p).length > 1 || !!p.name };
  };

  // What a created draft needs beyond campaign/create: each is one logged catalog action. A pure list; the screen dispatches it.
  B.extras = function (brief, id, w) {
    var out = [], kind = brief.sendKind || 'oneoff', hasOwned = (brief.channels || []).some(function (c) { return ((MC.CH && MC.CH.OWNED) || ['email', 'sms', 'push']).indexOf(c) >= 0; });
    if (kind !== 'oneoff') out.push({ type: 'chx/setSendKind', payload: { id: id, kind: kind } });
    var hold = num(brief.holdoutPct) ? brief.holdoutPct : null, shows = MC.chx && MC.chx.sendKindShows ? MC.chx.sendKindShows(kind) : { holdout: true };
    if (shows.holdout && hold !== null) {
      var base = w && w.guardrails && num(w.guardrails.holdoutPct) ? w.guardrails.holdoutPct : 10;
      if (hold !== base || hold === 0) out.push({ type: 'cdepth/setHoldout', payload: hold === 0 ? { id: id, pct: 0, reason: String(brief.holdoutReason || '').trim() } : { id: id, pct: hold } });
    }
    if (shows.holdout && brief.rollout && hasOwned) out.push({ type: 'campaign/setRollout', payload: { id: id, pct: brief.rollout.pct, hours: brief.rollout.hours } });
    /* PAD-1 stub: a paid channel in the plan becomes a paid object (objective, ad set, daily budget, learning state) the Campaign Manager can then edit */
    var c = w && w.campaigns && w.campaigns.byId[id];
    if (c && kind !== 'transactional' && MC.chx && MC.chx.OBJECTIVES && MC.chx.OBJECTIVES[brief.objective || 'sales']) {
      var days = Math.max(1, Math.round((c.endTick - c.startTick) / 24));
      [['social', 'meta', 'social'], ['web', 'google', 'search']].forEach(function (x) {
        if ((brief.channels || []).indexOf(x[0]) < 0) return;
        var spend = c.budget && c.budget.byChannel ? c.budget.byChannel[x[0]] || 0 : 0, daily = Math.max(1, Math.round(spend / days));
        out.push({ type: 'chx/put', payload: { obj: { kind: 'paid', campaignId: id, name: (c.name + ' ' + (x[0] === 'web' ? 'search ads' : 'social ads')).slice(0, 80), platform: x[1], format: x[2], objective: brief.objective || 'sales',
          budgetMode: 'daily', budget: daily, state: 'draft', ratios: [], keywords: '', negatives: '', groups: [{ id: 'g1', name: x[2] === 'search' ? 'Ad group 1' : 'Ad set 1', audienceId: c.segmentId || '', budget: daily, placements: 'auto' }] } } });
      });
    }
    return out;
  };
})();
