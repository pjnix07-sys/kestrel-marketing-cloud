/* Marketing Cloud - MC.whatif: "see what will happen before it happens" (Phase 4b, lane G; docs/GAPS-PLAN.md D4, D5, D6).
   D4  Dry-run a journey: dryRun() walks one person (a real profile or a made-up one) through a journey or program step by step,
       with timings, the branch taken and why, the message that goes out, and the shifts the send path would make (consent, rest,
       weekly and daily caps, quiet hours, send window). project() says how many people are expected at each step before launch.
   D5  What-if: goalForecast() (the goal brief-back) and campaignForecast() (the campaign plan) redraw a forecast range from changed
       target, deadline, budget, discount and channels. They reuse the Planner's forecast, MC.launch.forecast and the offer multipliers.
   D6  Offer impact: offerCurve() gives extra orders, margin given away and net margin by discount depth, with the margin floor.
   Everything here is a pure read of the world: no clock, no randomness, nothing dispatched, nothing stored. The sample workspace uses
   the same models the Planner and Offers already use; a real workspace uses only its own history and says "not enough data" when it
   has none (no simulated numbers). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var W = MC.whatif = MC.whatif || {};

  var OWNED = ['email', 'sms', 'push'];
  var CH_WORD = { email: 'email', sms: 'SMS', push: 'push message' };
  var Z80 = 1.2816;
  function J() { return MC.journey; }
  function GR() { return MC.guardrails; }
  function T() { return MC.time; }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function isReal(w) { return !!(w && w.meta && w.meta.real); }
  function r0(x) { return Math.round(x); }
  function clamp(x, lo, hi) { return x < lo ? lo : (x > hi ? hi : x); }
  function plural(n, a, b) { return MC.fmt.num(Math.round(n)) + ' ' + (n === 1 ? a : b); }
  function money(x, c) { return MC.fmt.money(x, c ? { compact: true } : undefined); }
  function camp(w, id) { return (w && w.campaigns && w.campaigns.byId && w.campaigns.byId[id]) || null; }
  function first(name) { return String(name || '').split(' ')[0]; }
  function hourWord(h) { return J().hourWord(h); }
  function whenText(t) { return MC.fmt.date(t) + ', ' + hourWord(T().hourOf(t)); }
  function lower(s) { return s ? s.charAt(0).toLowerCase() + s.slice(1) : s; }

  /* ======================= people ======================= */
  W.BEHAVIOURS = [
    { id: 'ignore', label: 'Ignores every message' },
    { id: 'open', label: 'Opens, does not click' },
    { id: 'click', label: 'Opens and clicks' },
    { id: 'order', label: 'Orders after the first message' }
  ];
  W.DEFAULT_BEHAVIOUR = 'click';
  var TZ_CHOICES = [{ value: 0, label: 'Same time zone as the workspace' }, { value: 3, label: '3 hours ahead (East Coast)' }, { value: -2, label: '2 hours behind' }];
  W.TZ_CHOICES = TZ_CHOICES;

  function sent7Of(P, i) {
    var o = {};
    OWNED.forEach(function (ch, c) { var s = 0; for (var q = 0; q < 7; q++) s += P.sent7[i * 21 + c * 7 + q]; o[ch] = s; });
    return o;
  }
  // A real profile as a plain traits object (first name only, never an email or phone).
  W.personFrom = function (world, idx) {
    var P = world.profiles;
    if (!P || !(idx >= 0 && idx < P.n)) return null;
    var BIT = MC.CH.BIT, can = {}, asked = {};
    OWNED.forEach(function (ch) { asked[ch] = !!(P.consent[idx] & BIT[ch]); can[ch] = asked[ch] && !(P.unsub[idx] & BIT[ch]); });
    var states = (MC.data && MC.data.STATES) || [], st = states[P.state[idx]];
    var bc = P.bestCh ? P.bestCh[idx] : 255;
    return { source: 'profile', idx: idx, id: P.id[idx], name: first(P.name && P.name[idx]), region: st ? (typeof st === 'string' ? st : (st.label || st.id || '')) : '',
      can: can, asked: asked, bestCh: bc === 255 || bc === undefined ? null : OWNED[bc] || null, bestHr: P.bestHr ? P.bestHr[idx] % 24 : null,
      prop: P.prop ? P.prop[idx] : 0, sent7: sent7Of(P, idx), sup: { email: P.supUntil[idx * 3], sms: P.supUntil[idx * 3 + 1], push: P.supUntil[idx * 3 + 2] },
      tz: GR().tzOffsets(world)[idx] || 0 };
  };
  // A made-up person. patch: { name, can:{email,sms,push}, bestCh, bestHr, prop, tz }.
  W.madeUp = function (patch) {
    patch = patch || {};
    var can = { email: true, sms: true, push: true };
    OWNED.forEach(function (ch) { if (patch.can && patch.can[ch] === false) can[ch] = false; });
    return { source: 'made', idx: -1, id: 'made-up', name: patch.name === undefined ? 'Alex' : String(patch.name).slice(0, 24), region: '', can: can, asked: { email: can.email, sms: can.sms, push: can.push },
      bestCh: OWNED.indexOf(patch.bestCh) >= 0 ? patch.bestCh : 'email', bestHr: isNum(patch.bestHr) ? patch.bestHr % 24 : 10, prop: isNum(patch.prop) ? patch.prop : 0.4,
      sent7: { email: 0, sms: 0, push: 0 }, sup: { email: -9999, sms: -9999, push: -9999 }, tz: isNum(patch.tz) ? patch.tz : 0 };
  };

  // Audience of a campaign or program as a bit array (what the send path would use); null when it has none.
  function audienceOf(world, c) {
    try { return MC.sim.audienceBits(world, { segmentId: c.segmentId, include: c.include || [], suppress: c.suppress || [] }); } catch (e) { return null; }
  }
  // pickPeople(world, c, max) -> [{ idx, label, hint }]: real people from the audience (spread through it, same every time).
  W.pickPeople = function (world, c, max) {
    max = max || 12;
    var P = world.profiles, bits = c ? audienceOf(world, c) : null, ids = [], i;
    if (!P || !P.n) return [];
    for (i = 0; i < P.n; i++) if (!bits || bits[i]) ids.push(i);
    if (!ids.length) for (i = 0; i < P.n; i++) ids.push(i);
    var out = [], step = Math.max(1, Math.floor(ids.length / max));
    for (var k = 0; k < ids.length && out.length < max; k += step) {
      var p = W.personFrom(world, ids[k]);
      out.push({ idx: ids[k], label: (p.name || 'Customer') + (p.region ? ', ' + p.region : ''), hint: [p.can.email ? 'email' : null, p.can.sms ? 'SMS' : null, p.can.push ? 'push' : null].filter(Boolean).join(', ') || 'no consent' });
    }
    return out;
  };

  /* ======================= D4: the walk ======================= */
  function ruleReason(r, yes, person) {
    r = r || {};
    var Y = yes ? 'Yes: ' : 'No: ', who = person.name || 'they';
    if (r.kind === 'consent') return Y + who + (yes ? ' can' : ' cannot') + ' be messaged by ' + (CH_WORD[r.value] || 'that channel') + '.';
    if (r.kind === 'propensityAbove') return Y + 'their chance to buy is ' + Math.round((person.prop || 0) * 100) + '%, ' + (yes ? 'above' : 'not above') + ' the ' + Math.round((r.value <= 1 ? r.value * 100 : r.value) || 0) + '% line.';
    if (r.kind === 'bestChannelIs') return Y + 'their best channel is ' + (person.bestCh ? CH_WORD[person.bestCh] : 'not known yet') + '.';
    if (r.kind === 'hasTag') return Y + 'the tag “' + (r.tag || '') + '” ' + (yes ? 'is' : 'is not') + ' on them.';
    var did = { opened: ['opened the last message', 'did not open the last message'], clicked: ['clicked the last message', 'did not click the last message'], purchased: ['ordered', 'did not order'] }[r.kind];
    if (r.kind === 'did') did = [J().EVENT_DID[r.event] || 'did it', 'did not do it'];
    return Y + 'in this test they ' + (did ? did[yes ? 0 : 1] : 'match the rule') + '.';
  }

  // The message (variant) a send step would use: live first, else anything not retired. Null when nothing is written for the channel.
  function variantFor(world, cid, ch) {
    var vs = MC.catalog.variantsOf(world, cid, ch) || [], pick = null;
    vs.forEach(function (v) { if (!pick && v.status === 'live') pick = v; });
    vs.forEach(function (v) { if (!pick && v.status !== 'retired') pick = v; });
    return pick;
  }

  /* dryRun(world, c, person, opts) -> { ok, reason, rows:[...], end:{ text, at, hours }, person, assumptions[] }
     opts: { steps (an unsaved draft), exitOnOrder, behaviour, startTick, splits:{stepId: pathId} } */
  W.dryRun = function (world, c, person, opts) {
    opts = opts || {};
    var steps = opts.steps || (c && c.journey && c.journey.steps) || [];
    if (!c || !steps.length) return { ok: false, reason: 'This has no journey to test yet.', rows: [] };
    if (!person) return { ok: false, reason: 'Pick a person to test with.', rows: [] };
    var K = MC.sim.CONST, g = world.guardrails || {}, quiet = g.quiet || { start: 21, end: 8, channels: ['sms', 'push'] };
    var freqCap = g.freqCap || { email: 4, sms: 2, push: 5 };
    var ctx = person.idx >= 0 ? GR().capContext(world, c) : { limit: GR().capLimit(world, c), cls: GR().messageClass(c), clsOf: [], rules: [] };
    var P = world.profiles, sendHour = c.sendHour || {}, beh = opts.behaviour || W.DEFAULT_BEHAVIOUR;
    var exitOnOrder = opts.exitOnOrder !== undefined ? !!opts.exitOnOrder : !!(c.journey && c.journey.exitOnOrder);
    var byId = J().byId(steps), start = isNum(opts.startTick) ? opts.startTick : world.meta.tick;
    var orderQueued = false, t = start, flags = 0, tags = {}, events = [], walkSent = { email: 0, sms: 0, push: 0 }, dayCount = {}, rows = [], end = null, nRow = 0;
    var E = world.enroll && world.enroll[c.id], ctl = E && person.idx >= 0 && E.ctl && E.ctl[person.idx];
    var assumptions = ['In this test ' + (person.name || 'they') + ' ' + lower(W.BEHAVIOURS.filter(function (b) { return b.id === beh; })[0].label.replace('Ignores every message', 'ignore every message')) + '.'];

    function quietFor(ch) { return (quiet.channels || []).indexOf(ch) >= 0; }
    function adaptiveHour(ch) {
      var bh = person.bestHr === null || person.bestHr === undefined ? K.ctlSendHour : person.bestHr;
      return quietFor(ch) ? GR().clampHour(bh, person.tz, quiet) : bh;
    }
    function hourOk(hr, ch) {
      if (quietFor(ch) && GR().inQuietFor(hr, person.tz, quiet)) return false;
      var sh = sendHour[ch];
      if (sh === 'adaptive') return hr === adaptiveHour(ch);
      if (typeof sh !== 'number') sh = K.ctlSendHour;
      return ((hr - sh + 24) % 24) < K.sendWindow;
    }
    function nextOk(from, ch) {
      for (var j = 0; j <= 72; j++) if (hourOk(T().hourOf(from + j), ch)) return from + j;
      return from + 24;
    }
    // Phase 7 N5: has this person reached a cap (7-day channel limit, daily cap or a rolling-window rule) for a send on `ch` at tick `at`?
    function capReached(ch, at) {
      if (person.sent7[ch] + walkSent[ch] >= (freqCap[ch] || 99)) return true;
      if (person.idx < 0) return false;
      var day0 = T().dayOf(at);
      if (ctx.limit > 0 && GR().sentToday(ctx, P, person.idx, day0) + (dayCount[day0] || 0) >= ctx.limit) return true;
      return !!(ctx.rules && ctx.rules.length && GR().ruleHit(ctx, ctx.rules, P, person.idx, at, MC.CH.IDX[ch]));
    }
    function addEvent(type, at) {
      events.push({ type: type, t: at });
      events.sort(function (a, b) { return a.t - b.t || (a.type < b.type ? -1 : 1); });
    }
    var BITS = { open: 1, click: 2, order: 4 };
    // Applies what the person did up to `until`; returns the order time when it ends the journey.
    function advanceTo(until) {
      while (events.length && events[0].t <= until) {
        var ev = events.shift();
        flags |= BITS[ev.type];
        if (ev.type === 'order' && exitOnOrder) return ev.t;
      }
      return null;
    }
    function row(s, o) {
      nRow++;
      var r = Object.assign({ n: nRow, stepId: s ? s.id : null, type: s ? s.type : 'end', title: s ? J().title(s) : '', at: t, hours: t - start, when: whenText(t), status: 'ok', what: '', why: '', shifts: [], message: null, branch: null }, o);
      rows.push(r);
      return r;
    }
    function finish(text, kind) { end = { text: text, at: t, hours: t - start, kind: kind || 'end' }; }
    function leaveOnOrder(at) {
      t = at;
      row(null, { type: 'order', title: 'Orders', what: (person.name || 'They') + ' place an order.', why: 'This journey stops sending to people once they order.', status: 'ok' });
      finish('Leaves the journey because they ordered.', 'order');
    }

    var cur = null;
    var entry = steps.filter(function (s) { return s.type === 'entry'; })[0] || steps[0];
    cur = entry;
    var guard = 0;
    while (cur && !end && guard++ < 80) {
      var ex = advanceTo(t);
      if (ex !== null) { leaveOnOrder(ex); break; }
      var s = cur, next = null;
      if (s.type === 'entry') {
        row(s, { what: 'Joins ' + (c.program ? 'the program.' : 'the journey.'), why: c.program ? 'They meet the entry rule.' : 'They are in the audience.' });
        next = s.next;
      } else if (s.type === 'wait') {
        var te = t + Math.max(1, s.waitH | 0), ex2 = advanceTo(te);
        if (ex2 !== null) { row(s, { what: 'Waits ' + J().duration(s.waitH) + '.', why: 'They order before the wait is over.' }); leaveOnOrder(ex2); break; }
        var r1 = row(s, { what: 'Waits ' + J().duration(s.waitH) + '.' });
        t = te; r1.until = whenText(t);
        next = s.next;
      } else if (s.type === 'waitUntil') {
        var u = s.until || {}, dl = t + Math.max(1, s.maxH | 0), outcome, at;
        if (u.kind === 'hour') {
          var dh = (((u.hour | 0) - T().hourOf(t)) % 24 + 24) % 24;
          if (t + dh <= dl) { outcome = 'happened'; at = t + dh; } else { outcome = 'timeout'; at = dl; }
        } else {
          var hit = events.filter(function (e) { return e.type === u.event && e.t <= dl; })[0];
          if (hit) { outcome = 'happened'; at = hit.t; } else { outcome = 'timeout'; at = dl; }
        }
        var r2 = row(s, { what: 'Waits ' + (u.kind === 'hour' ? 'until ' + hourWord(u.hour | 0) : 'until they ' + (J().EVENTS[u.event] || 'act')) + ', at most ' + J().duration(s.maxH | 0) + '.' });
        var ex3 = advanceTo(at);
        if (ex3 !== null) { r2.why = 'They order while waiting.'; leaveOnOrder(ex3); break; }
        t = at;
        r2.until = whenText(t);
        r2.branch = outcome === 'happened' ? (u.kind === 'hour' ? 'Time reached' : 'Happened') : 'Timed out';
        r2.why = outcome === 'happened' ? (u.kind === 'hour' ? 'The time of day came first.' : 'In this test they ' + (J().EVENTS[u.event] || 'act') + ' within the wait.') : 'Nothing happened within the longest wait, so it moves on.';
        next = outcome === 'timeout' && s.timeout !== undefined ? s.timeout : s.next;
      } else if (s.type === 'decide' || s.type === 'branch') {
        var yes, label, why, tgt, rule = s.rule || {};
        var flagYes = function (r) {
          if (r.kind === 'opened') return !!(flags & 1);
          if (r.kind === 'clicked') return !!(flags & 2);
          if (r.kind === 'purchased') return !!(flags & 4);
          if (r.kind === 'did') return !!(flags & (BITS[r.event] || 0));
          if (r.kind === 'consent') return !!person.can[r.value];
          if (r.kind === 'propensityAbove') return (person.prop || 0) > (+r.value || 0);
          if (r.kind === 'hasTag') return !!tags[r.tag];
          if (r.kind === 'bestChannelIs') return person.bestCh === r.value;
          return false;
        };
        if (s.type === 'decide' && rule.kind === 'bestChannel') {
          var nm = person.bestCh, to = nm && s.branches && s.branches[nm];
          tgt = to || s.no; label = to ? 'Best channel: ' + CH_WORD[nm] : 'Otherwise';
          why = nm ? 'Their best channel is ' + CH_WORD[nm] + (to ? '.' : ', and this step has no path for it.') : 'Their best channel is not known yet.';
          row(s, { what: 'Chooses a path by best channel.', branch: label, why: why });
        } else if (s.type === 'decide') {
          yes = flagYes(rule); tgt = yes ? s.yes : s.no;
          row(s, { what: 'Checks whether they ' + J().ruleText(rule) + '.', branch: yes ? 'Yes' : 'No', why: ruleReason(rule, yes, person) });
        } else {
          var hitC = null;
          (s.cases || []).forEach(function (cs) { if (!hitC && flagYes(cs.rule || {})) hitC = cs; });
          tgt = hitC ? hitC.next : s.else;
          row(s, { what: 'Takes the first rule that fits.', branch: hitC ? (hitC.label || 'If they ' + J().ruleText(hitC.rule)) : 'Otherwise',
            why: hitC ? 'They ' + J().ruleText(hitC.rule) + '.' : 'No rule fits, so the “otherwise” path.' });
        }
        next = tgt;
      } else if (s.type === 'split') {
        var list = s.split || [], pick = null, how;
        if (person.idx >= 0) {
          var x = MC.util.fnv1a(P.id[person.idx] + '|' + c.id + '|' + s.id) % 100, cum = 0;
          for (var q = 0; q < list.length && !pick; q++) { cum += list[q].pct; if (x < cum) pick = list[q]; }
          pick = pick || list[list.length - 1];
          how = 'A fixed share of their ID puts them on this path, the same way the live journey does.';
        } else {
          pick = list.filter(function (b) { return opts.splits && opts.splits[s.id] === b.id; })[0] || list[0];
          how = 'People are split at random; for a made-up person you pick the path.';
        }
        row(s, { what: 'Sends people down one of ' + list.length + ' paths by percent.', branch: pick ? (pick.label || 'Path') + ' · ' + pick.pct + '%' : '', why: how, splitId: s.id, splitPaths: list.map(function (b) { return { id: b.id, label: (b.label || 'Path') + ' · ' + b.pct + '%' }; }), splitPicked: pick && pick.id });
        next = pick ? pick.next : null;
      } else if (s.type === 'update') {
        tags[s.tag] = s.op === 'untag' ? 0 : 1;
        row(s, { what: s.op === 'untag' ? 'Removes the tag “' + s.tag + '”.' : 'Adds the tag “' + s.tag + '”.' });
        next = s.next;
      } else if (s.type === 'exit') {
        row(s, { what: 'Leaves the journey.' });
        finish('Leaves the journey.', 'exit');
        break;
      } else if (s.type === 'send') {
        var ch = s.channel, shifts = [], status = 'sent', why2 = '', msg = null, sendAt = t, capDrop = false;
        var label2 = (CH_WORD[ch] || ch);
        if (OWNED.indexOf(ch) < 0 || (c.channels || []).indexOf(ch) < 0 || (c.channelPaused && c.channelPaused[ch])) { status = 'skipped'; why2 = 'This ' + (c.program ? 'program' : 'campaign') + ' is not using ' + label2 + ' (or it is paused), so the step is skipped.'; }
        else if (person.idx >= 0 && MC.sim.inUniversalHoldout && MC.sim.inUniversalHoldout(world, person.idx)) { status = 'skipped'; why2 = 'They are in the small group that never gets owned-channel messages, so we can measure what messaging does.'; }
        else if (ctl) { status = 'skipped'; why2 = 'They are in the held-out group for this ' + (c.program ? 'program' : 'campaign') + ', so nothing is sent to them.'; }
        else if (!variantFor(world, c.id, ch)) { status = 'skipped'; why2 = 'No ' + label2 + ' is written yet, so there is nothing to send.'; }
        else if (!person.can[ch]) { status = 'skipped'; why2 = person.asked[ch] ? (person.name || 'They') + ' unsubscribed from ' + label2 + '.' : (person.name || 'They') + ' never agreed to ' + label2 + '.'; }
        else if (GR().onCapOf(s) !== 'wait' && capReached(ch, t)) { status = 'skipped'; capDrop = GR().onCapOf(s) === 'drop'; why2 = 'Skipped (cap): they have hit a cap on ' + label2 + ', and this step is set to ' + (capDrop ? 'leave the journey' : 'skip the message and carry on') + '.'; }
        else {
          var day = T().dayOf(t);
          if (person.sup[ch] > t) { shifts.push('Resting from ' + label2 + ' until ' + whenText(person.sup[ch]) + '.'); t = person.sup[ch]; }
          if (person.sent7[ch] + walkSent[ch] >= (freqCap[ch] || 99)) { shifts.push('Weekly limit for ' + label2 + ' reached (' + (person.sent7[ch] + walkSent[ch]) + ' of ' + (freqCap[ch] || 99) + '): waits a day and assumes it clears.'); t = T().tickOf(T().dayOf(t) + 1, 0); }
          var tries = 0;
          for (;;) {
            day = T().dayOf(t);
            var ring = person.idx >= 0 ? GR().sentToday(ctx, P, person.idx, day) : 0;
            if (ctx.limit > 0 && ring + (dayCount[day] || 0) >= ctx.limit && tries++ < 20) { shifts.push('Daily limit of ' + ctx.limit + ' ' + (ctx.limit === 1 ? 'message' : 'messages') + ' reached on ' + MC.fmt.dayShort(day) + ': moves to the next day.'); t = T().tickOf(day + 1, 0); continue; }
            break;
          }
          var ideal = t;
          if (!hourOk(T().hourOf(t), ch)) {
            var inQ = quietFor(ch) && GR().inQuietFor(T().hourOf(t), person.tz, quiet);
            t = nextOk(t, ch);
            shifts.push(inQ ? 'Held for quiet hours (' + hourWord(quiet.start) + ' to ' + hourWord(quiet.end) + ' in their time): goes at ' + hourWord(T().hourOf(t)) + '.' : 'Waits for the send window: goes at ' + hourWord(T().hourOf(t)) + '.');
          }
          if (t > ideal && ctx.limit > 0) { /* the new day may differ; the daily count is checked once more below */ }
          var d2 = T().dayOf(t);
          dayCount[d2] = (dayCount[d2] || 0) + 1; walkSent[ch]++;
          var v = variantFor(world, c.id, ch);
          msg = { variantId: v.id, channel: ch, name: v.name };
          why2 = 'Sent' + (shifts.length ? ' after the shifts below.' : ' at the next send time.');
          sendAt = t;
          var ex4 = advanceTo(t);
          if (ex4 !== null) { leaveOnOrder(ex4); break; }
          if (beh !== 'ignore') {
            addEvent('open', t + 1);
            if (beh === 'click' || beh === 'order') addEvent('click', t + 2);
            if (beh === 'order' && !(flags & 4) && !orderQueued) { orderQueued = true; addEvent('order', t + 5); }
          }
        }
        row(s, { what: status === 'sent' ? 'Sends ' + (ch === 'email' ? 'an email' : ch === 'sms' ? 'an SMS' : 'a push message') + '.' : 'Does not send ' + (ch === 'email' ? 'the email' : ch === 'sms' ? 'the SMS' : 'the push message') + '.',
          status: status === 'sent' ? (shifts.length ? 'shifted' : 'ok') : 'skipped', why: why2, shifts: shifts, message: msg, at: sendAt, hours: sendAt - start, when: whenText(sendAt) });
        if (capDrop) { finish('Leaves the journey because a cap held the message back.', 'exit'); break; }
        next = s.next;
      } else { row(s, { what: 'Unknown step.' }); break; }
      if (end) break;
      if (next === undefined || next === null || !byId[next]) {
        finish('The journey ends here: this path leads nowhere.', 'dead');
        break;
      }
      cur = byId[next];
    }
    if (!end) finish(guard >= 80 ? 'Stopped after 80 steps; the journey may loop.' : 'The journey ends.', 'end');
    return { ok: true, rows: rows, end: end, person: person, start: start, assumptions: assumptions, behaviour: beh };
  };

  /* ======================= D4: projected counts per step ======================= */
  // What past sends on a channel did, from this workspace's own results: per message sent, opened; per open, clicked; per click, ordered.
  W.rates = function (world, ch) {
    var F = MC.F, days = (world.metrics && world.metrics.days) || [], s = 0, dv = 0, o = 0, k = 0, v = 0;
    for (var i = 0; i < days.length; i++) {
      var cm = days[i].c;
      if (!cm) continue;
      var ids = Object.keys(cm).sort();
      for (var j = 0; j < ids.length; j++) {
        var cd = cm[ids[j]], f = cd && cd.ch && cd.ch[ch];
        if (!f) continue;
        s += f[F.SENT]; dv += f[F.DELIV]; o += f[F.OPEN]; k += f[F.CLICK]; v += f[F.CONV];
      }
    }
    var ok = s >= 300 && dv > 0 && (o > 0 || k > 0);
    if (!ok) return { ok: false, sends: s, why: s < 300 ? 'Only ' + MC.fmt.num(Math.round(s)) + ' ' + (ch === 'push' ? 'push' : CH_WORD[ch] || ch) + ' messages have been sent so far.' : 'No opens or clicks are recorded for ' + (ch === 'push' ? 'push' : CH_WORD[ch] || ch) + ' yet.' };
    function iv(p, n) { var se = Math.sqrt(Math.max(0, p * (1 - p)) / Math.max(1, n)); return { lo: clamp(p - Z80 * se, 0, 1), mid: p, hi: clamp(p + Z80 * se, 0, 1) }; }
    return { ok: true, sends: s, po: iv(o / s, s), pc: iv(o > 0 ? k / o : 0, o), pv: iv(k > 0 ? v / k : 0, k) };
  };

  function treatedAudience(world, c) {
    var P = world.profiles, bits = audienceOf(world, c), uh = MC.sim.universalHoldoutBits ? MC.sim.universalHoldoutBits(world) : null;
    var hold = typeof c.holdoutPct === 'number' ? c.holdoutPct : (world.guardrails && typeof world.guardrails.holdoutPct === 'number' ? world.guardrails.holdoutPct : 10);
    var BIT = MC.CH.BIT, n = 0, cons = { email: 0, sms: 0, push: 0 }, best = { email: 0, sms: 0, push: 0 }, props = [];
    for (var i = 0; i < P.n; i++) {
      if (bits && !bits[i]) continue;
      if (uh && uh[i]) continue;
      n++;
      OWNED.forEach(function (ch) { if ((P.consent[i] & BIT[ch]) && !(P.unsub[i] & BIT[ch])) cons[ch]++; });
      if (P.bestCh && P.bestCh[i] < 3) best[OWNED[P.bestCh[i]]]++;
      props.push(P.prop ? P.prop[i] : 0);
    }
    var treat = n * (1 - hold / 100);
    return { n: n, treated: treat, hold: hold, cons: cons, best: best, props: props };
  }
  function share(a, ch) { return a.n > 0 ? a.cons[ch] / a.n : 0; }

  /* project(world, c, opts) -> { ok, reason, people, perWeek, label, rows:{ stepId: { lo, mid, hi, sends?: {lo,mid,hi}, text, unknown } }, notes[] }
     Expected people entering each step, with a range from how little history there is. */
  W.project = function (world, c, opts) {
    opts = opts || {};
    var steps = opts.steps || (c && c.journey && c.journey.steps) || [];
    if (!c || !steps.length) return { ok: false, reason: 'No journey to project.', rows: {} };
    var aud = treatedAudience(world, c), perWeek = null, base;
    var prog = c.program && MC.programs ? MC.programs.preview(world, c, 30) : null;
    if (prog) { perWeek = prog.perWeek; base = prog.perWeek * (1 - aud.hold / 100); }
    else base = aud.treated;
    if (!(base > 0)) return { ok: false, reason: prog ? 'No one would have entered this program in the last 30 days.' : 'This audience is empty.', rows: {} };
    var byId = J().byId(steps), entry = steps.filter(function (s) { return s.type === 'entry'; })[0] || steps[0];
    var rates = {}, notes = [], unknownCh = {};
    OWNED.forEach(function (ch) { rates[ch] = W.rates(world, ch); });
    steps.forEach(function (s) { if (s.type === 'send' && s.channel && rates[s.channel] && !rates[s.channel].ok) unknownCh[s.channel] = rates[s.channel].why; });
    Object.keys(unknownCh).forEach(function (ch) { notes.push('Not enough data on ' + (CH_WORD[ch] || ch) + ': ' + unknownCh[ch] + ' Counts after a ' + (CH_WORD[ch] || ch) + ' step that depend on opens or orders are left out.'); });
    // topological order; loops make a projection meaningless
    var indeg = {}, order = [];
    steps.forEach(function (s) { indeg[s.id] = 0; });
    steps.forEach(function (s) { J().refs(s).forEach(function (to) { if (byId[to]) indeg[to]++; }); });
    var q = steps.filter(function (s) { return indeg[s.id] === 0; }).map(function (s) { return s.id; });
    while (q.length) {
      var id = q.shift(); order.push(id);
      J().refs(byId[id]).forEach(function (to) { if (byId[to] && --indeg[to] === 0) q.push(to); });
    }
    if (order.length !== steps.length) return { ok: false, reason: 'This journey loops back on itself, so counts cannot be projected.', rows: {} };
    var exitOnOrder = opts.exitOnOrder !== undefined ? !!opts.exitOnOrder : !!(c.journey && c.journey.exitOnOrder);
    var chans = steps.filter(function (s) { return s.type === 'send'; }).map(function (s) { return s.channel; });
    function propShare(v) { var n = 0; aud.props.forEach(function (p) { if (p > v) n++; }); return aud.props.length ? n / aud.props.length : 0; }
    function bestShare(ch) { var tot = aud.best.email + aud.best.sms + aud.best.push; return tot ? aud.best[ch] / tot : 0; }
    function run(which) {
      var mass = {}, out = {};
      steps.forEach(function (s) { mass[s.id] = {}; out[s.id] = { enter: 0, sends: 0 }; });
      mass[entry.id]['0|'] = base;
      function put(id, key, m) { if (!byId[id]) return; var o = mass[id]; o[key] = (o[key] || 0) + m; }
      function ev(r, kind) { var x = r[kind]; return x ? x[which] : NaN; }
      function stateYes(r, key) {
        var f = +key.split('|')[0], tg = key.split('|')[1].split(',');
        if (r.kind === 'opened') return !!(f & 1);
        if (r.kind === 'clicked') return !!(f & 2);
        if (r.kind === 'purchased') return !!(f & 4);
        if (r.kind === 'did') return !!(f & ({ open: 1, click: 2, order: 4 }[r.event] || 0));
        if (r.kind === 'hasTag') return tg.indexOf(r.tag) >= 0;
        return null;
      }
      order.forEach(function (id) {
        var s = byId[id], keys = Object.keys(mass[id]).sort(), total = 0;
        keys.forEach(function (k) { total += mass[id][k]; });
        out[id].enter = total;
        keys.forEach(function (key) {
          var m = mass[id][key], f = +key.split('|')[0], tgs = key.split('|')[1];
          if (s.type === 'entry' || s.type === 'wait') put(s.next, key, m);
          else if (s.type === 'update') {
            var l = tgs ? tgs.split(',') : [], i0 = l.indexOf(s.tag);
            if (s.op === 'untag') { if (i0 >= 0) l.splice(i0, 1); } else if (i0 < 0) { l.push(s.tag); l.sort(); }
            put(s.next, f + '|' + l.join(','), m);
          } else if (s.type === 'send') {
            var ch = s.channel, cs = (c.channels || []).indexOf(ch) >= 0 && OWNED.indexOf(ch) >= 0 ? share(aud, ch) : 0, rt = rates[ch];
            var sent = m * cs; out[id].sends += sent;
            put(s.next, key, m - sent);
            var po = rt && rt.ok ? rt.po[which] : NaN, pc = rt && rt.ok ? rt.pc[which] : NaN, pv = rt && rt.ok ? rt.pv[which] : NaN;
            var rest = sent;
            var seq = [[1, po], [3, pc], [7, pv]], carry = 1;
            var nf = f;
            // not opened stays; opened only; clicked; ordered
            var pO = po, pCk = po * pc, pOr = po * pc * pv;
            var parts = [[f, 1 - pO], [f | 1, pO - pCk], [f | 3, pCk - pOr], [f | 7, pOr]];
            parts.forEach(function (pt, ix) {
              var mm = sent * pt[1];
              if (ix === 3 && exitOnOrder) return;   // ordered: leaves the journey
              put(s.next, pt[0] + '|' + tgs, mm);
            });
            void rest; void seq; void carry; void nf;
          } else if (s.type === 'waitUntil') {
            var u = s.until || {}, pe = 1;
            if (u.kind !== 'hour') {
              var pp = [];
              OWNED.forEach(function (ch) { if (chans.indexOf(ch) >= 0 && rates[ch].ok) pp.push(ch); });
              if (!pp.length) pe = NaN;
              else { var acc = 0; pp.forEach(function (ch) { var rr = rates[ch], a = rr.po[which], b = a * rr.pc[which], d = b * rr.pv[which]; acc += u.event === 'open' ? a : u.event === 'click' ? b : d; }); pe = acc / pp.length; }
              var bit = { open: 1, click: 2, order: 4 }[u.event] || 0;
              if (f & bit) pe = 1;
              put(s.next, (f | bit) + '|' + tgs, m * pe);
              put(s.timeout === undefined ? s.next : s.timeout, key, m * (1 - pe));
            } else put(s.next, key, m);
          } else if (s.type === 'decide') {
            var r = s.rule || {};
            if (r.kind === 'bestChannel') {
              var left = m;
              OWNED.forEach(function (ch) { var to = s.branches && s.branches[ch], mm = m * bestShare(ch); left -= mm; put(to || s.no, key, mm); });
              put(s.no, key, left);
            } else {
              var y = stateYes(r, key), py;
              if (y !== null) py = y ? 1 : 0;
              else if (r.kind === 'consent') py = OWNED.indexOf(r.value) >= 0 ? share(aud, r.value) : 0;
              else if (r.kind === 'propensityAbove') py = propShare(+r.value || 0);
              else if (r.kind === 'bestChannelIs') py = bestShare(r.value);
              else py = 0;
              put(s.yes, key, m * py); put(s.no, key, m * (1 - py));
            }
          } else if (s.type === 'split') {
            (s.split || []).forEach(function (b) { put(b.next, key, m * b.pct / 100); });
          } else if (s.type === 'branch') {
            var remain = m;
            (s.cases || []).forEach(function (cs2) {
              var rr = cs2.rule || {}, yy = stateYes(rr, key), p2;
              if (yy !== null) p2 = yy ? 1 : 0;
              else if (rr.kind === 'consent') p2 = share(aud, rr.value);
              else if (rr.kind === 'propensityAbove') p2 = propShare(+rr.value || 0);
              else if (rr.kind === 'bestChannelIs') p2 = bestShare(rr.value);
              else p2 = 0;
              var mm = remain * p2; remain -= mm; put(cs2.next, key, mm);
            });
            put(s.else, key, remain);
          }
        });
      });
      void ev;
      return out;
    }
    var lo = run('lo'), mid = run('mid'), hi = run('hi'), rows = {};
    steps.forEach(function (s) {
      var a = [lo[s.id].enter, mid[s.id].enter, hi[s.id].enter], b = [lo[s.id].sends, mid[s.id].sends, hi[s.id].sends];
      var unknown = !isFinite(a[1]);
      var r = { unknown: unknown, enter: unknown ? null : { lo: r0(Math.min.apply(null, a)), mid: r0(a[1]), hi: r0(Math.max.apply(null, a)) } };
      if (s.type === 'send') r.sends = isFinite(b[1]) ? { lo: r0(Math.min.apply(null, b)), mid: r0(b[1]), hi: r0(Math.max.apply(null, b)) } : null;
      r.text = unknown ? 'Not enough data yet' : rangeText(r.enter) + (prog ? ' a week' : '');
      if (s.type === 'send' && r.sends && r.enter && r.sends.mid < r.enter.mid - 0.5) r.skipText = plural(r.enter.mid - r.sends.mid, 'person', 'people') + ' skipped (no consent for ' + (CH_WORD[s.channel] || s.channel) + ')';
      rows[s.id] = r;
    });
    return { ok: true, people: aud.n, treated: aud.treated, perWeek: perWeek, program: !!prog, holdoutPct: aud.hold, rows: rows, notes: notes };
  };
  function rangeText(r) {
    if (!r) return '';
    if (r.lo === r.hi || r.hi - r.lo < Math.max(2, r.mid * 0.04)) return '~' + MC.fmt.num(r.mid);
    return MC.fmt.num(r.lo) + ' to ' + MC.fmt.num(r.hi);
  }
  W.rangeText = rangeText;

  /* ======================= D6: offer multipliers (shared by D5 and D6) ======================= */
  function refCampaign(world, cid) {
    if (cid && camp(world, cid)) return cid;
    var ids = (world.campaigns && world.campaigns.order) || [], pick = null;
    ids.forEach(function (id) { var c = camp(world, id); if (!pick && c && !c.program && (c.status === 'draft' || c.status === 'scheduled')) pick = id; });
    ids.forEach(function (id) { var c = camp(world, id); if (!pick && c && !c.program) pick = id; });
    return pick;
  }
  // factors(world, cid) -> { ok, reason, basis, mult:{ tier:{lo,mid,hi} }, base:{lo,mid,hi}, options, forecast } from the same model the Planner's offer suggestion uses.
  W.offerFactors = function (world, cid) {
    var id = refCampaign(world, cid);
    if (!id || !MC.offers) return { ok: false, reason: 'There is no campaign to learn from yet.' };
    var f = MC.offers.forecast(world, id);
    if (!f.ok) return { ok: false, reason: f.reason };
    var none = f.options.filter(function (o) { return o.key === 'none'; })[0], mult = {};
    f.options.forEach(function (o) {
      if (!o.orders || !none || !none.orders) return;
      mult[o.key] = { lo: o.orders.lo / none.orders.lo, mid: o.orders.mid / none.orders.mid, hi: o.orders.hi / none.orders.hi };
    });
    return { ok: true, basis: f.basis, mult: mult, base: none.orders, forecast: f, campaignId: id };
  };
  var DISC = { none: 0, freeship: 0, pct15: 0.15, pct25: 0.25, gift: 0 };
  W.TIER_LABEL = { none: 'No offer', freeship: 'Free shipping', pct15: '15% off', pct25: '25% off', gift: 'A free gift' };
  // Revenue effect of moving from tier a to tier b: more orders, each at a lower price. null when the history cannot say.
  function offerEffect(world, fx, a, b, revenue) {
    if (!fx || !fx.ok || !fx.mult[a] || !fx.mult[b]) return null;
    var pr = revenue ? (1 - DISC[b]) / (1 - DISC[a]) : 1;
    return { lo: fx.mult[b].lo / fx.mult[a].lo * pr, mid: fx.mult[b].mid / fx.mult[a].mid * pr, hi: fx.mult[b].hi / fx.mult[a].hi * pr };
  }
  W.offerEffect = offerEffect;   // used by MC.replan: the same offer multipliers, for counts (revenue=false) or revenue (true)

  /* ======================= D5: forecasts that move with the sliders ======================= */
  var GOAL_NOUN = { revenue: 'in revenue', orders: 'orders', reactivations: 'win-backs', signups: 'sign-ups' };
  function finish5(world, base, target, effect, mode) {
    var lo = base.lo, mid = base.mid, hi = base.hi;
    if (effect) {   // the likely change moves the whole range; how unsure the offer effect is widens it a little
      var e = effect.mid > 0 ? Math.max(0, (effect.hi - effect.lo) / (2 * effect.mid)) * 0.5 : 0;
      lo *= effect.mid * (1 - e); mid *= effect.mid; hi *= effect.mid * (1 + e);
    }
    if (lo > mid) lo = mid;
    if (hi < mid) hi = mid;
    var chance = null;
    if (isNum(target) && target > 0) {
      var sd = Math.max(1e-9, (hi - lo) / (2 * Z80));
      chance = clamp(MC.util.normCdf((mid - target) / sd), 0, 1);
    }
    return { lo: lo, mid: mid, hi: hi, chance: chance, target: target || null };
  }
  // Pick the offer tier for a discount limit (null = no limit) the way the Planner does.
  W.tierFor = function (template, cap) {
    return MC.lead.offerFor(template, isNum(cap) ? [{ kind: 'maxDiscountPct', value: cap }] : []);
  };
  /* goalForecast(world, s) s: { metric, template, target, byDay, budget, discountCap, channels, segmentId }
     -> { ok, reason, lo, mid, hi, chance, target, unit, noun, basis, notes[] } */
  W.goalForecast = function (world, s) {
    var L = MC.lead, notes = [], today = T().dayOf(world.meta.tick);
    var none = function (why) { return { ok: false, reason: why, notes: [] }; };
    if (!s || !s.metric) return none('Pick a goal to see a forecast.');
    if (s.metric === 'unsubs') return none('This goal spends nothing, so there is no range to forecast.');
    if (!(s.budget > 0)) return none('Set a budget ceiling to see a forecast.');
    if (!isNum(s.byDay) || s.byDay <= today) return none('Set a deadline to see a forecast.');
    var chans = (s.channels || []).filter(function (c) { return MC.CH.ALL.indexOf(c) >= 0; });
    if (!chans.length) return none('Switch on at least one channel to see a forecast.');
    var startDay = today + 1, endDay = Math.max(startDay + 1, Math.min(s.byDay, startDay + 27));
    if (s.byDay > startDay + 27) notes.push('The forecast covers the first four weeks of the plan.');
    var template = s.template || 'event', tier = W.tierFor(template, s.discountCap), tier0 = W.tierFor(template, null);
    var fx = W.offerFactors(world, null), eff = null, revenue = s.metric === 'revenue';
    if (tier !== tier0) {
      eff = offerEffect(world, fx, tier0, tier, revenue);
      if (!eff) notes.push('A lower discount limit changes what the plan offers, but there is not enough history with and without offers to say what that does to the result.');
    }
    var out, unit = revenue ? 'money' : 'count', baseR;
    if (!isReal(world)) {
      var gtype = L.GOAL_TYPE[s.metric] || 'revenue';
      var plan = MC.planner.plan(world, { goal: { type: gtype, target: null }, budget: Math.round(s.budget), startDay: startDay, endDay: endDay, channels: chans, segmentId: s.segmentId || null, offer: tier0 });
      var g = plan.sections.forecast.goal;
      baseR = { lo: g.lo, mid: g.mean, hi: g.hi };
      out = finish5(world, baseR, s.target, eff);
      out.basis = 'plan';
      out.why = 'The Planner’s forecast for ' + plural(chans.length, 'channel', 'channels') + ' and this budget, from how each channel has returned so far.';
    } else {
      if (!s.segmentId) return none('Pick an audience to see a forecast from your own past campaigns.');
      if (s.metric === 'signups') return none('Sign-up goals can’t be forecast from past campaigns yet.');
      var seg = world.segments.byId[s.segmentId];
      var pseudo = { id: '$whatif', segmentId: s.segmentId, include: [], channels: chans, goal: { type: 'revenue', target: 0 }, budget: { total: s.budget }, startTick: startDay * 24, endTick: (endDay + 1) * 24, status: 'draft' };
      var lf = MC.launch.forecast(world, pseudo);
      if (!lf.ok) return none(lf.text);
      var aov = MC.offers ? MC.offers.basis(world).price : 0;
      var div = revenue ? 1 : (aov > 0 ? aov : 0);
      if (!div) return none('Your average order value isn’t known yet, so orders can’t be forecast.');
      baseR = { lo: lf.lo / div, mid: lf.mid / div, hi: lf.hi / div };
      out = finish5(world, baseR, s.target, eff);
      out.basis = 'history';
      out.why = lf.why;
      void seg;
    }
    out.ok = true; out.unit = unit; out.noun = GOAL_NOUN[s.metric] || ''; out.notes = notes; out.byDay = endDay;
    return out;
  };

  function chWeights(world) {
    var w = {}, tot = 0;
    ((world.campaigns && world.campaigns.order) || []).forEach(function (id) {
      var c = camp(world, id);
      if (!c || c.program || c.status !== 'completed') return;
      var m = MC.metrics.campaign(world, id);
      if (!m || !m.byChannel) return;
      Object.keys(m.byChannel).sort().forEach(function (ch) { var r = m.byChannel[ch].revenue || 0; w[ch] = (w[ch] || 0) + r; tot += r; });
    });
    MC.CH.ALL.forEach(function (ch) { w[ch] = (tot > 0 ? w[ch] || 0 : 1) + (tot > 0 ? tot * 0.02 : 0); });
    return w;
  }
  /* campaignForecast(world, c, s) s: { budget, days, offer, channels } -> as goalForecast, in revenue. */
  W.campaignForecast = function (world, c, s) {
    var none = function (why) { return { ok: false, reason: why, notes: [] }; };
    if (!c) return none('No campaign.');
    var chans = (s.channels || c.channels || []).filter(function (x) { return (c.channels || []).indexOf(x) >= 0; });
    if (!chans.length) return none('Switch on at least one channel to see a forecast.');
    var budget = isNum(s.budget) ? s.budget : c.budget.total, days = isNum(s.days) ? s.days : Math.max(1, (c.endTick - c.startTick) / 24);
    var by = {}, cur = c.budget && c.budget.byChannel || {}, tot = 0;
    chans.forEach(function (ch) { tot += cur[ch] || 0; });
    chans.forEach(function (ch) { by[ch] = tot > 0 ? (cur[ch] || 0) / tot * budget : budget / chans.length; });
    var curDays = Math.round((c.endTick - c.startTick) / 24);
    var cc = Object.assign({}, c, { channels: chans, budget: budget === c.budget.total ? c.budget : { total: budget, byChannel: by }, endTick: Math.round(days) === curDays ? c.endTick : c.startTick + Math.round(days) * 24 });
    var lf = MC.launch.forecast(world, cc);
    if (!lf.ok) return none(lf.text);
    var base = { lo: lf.lo, mid: lf.mid, hi: lf.hi }, notes = [];
    var wts = chWeights(world), shareNew = 0, shareOld = 0;
    chans.forEach(function (ch) { shareNew += wts[ch] || 0; });
    (c.channels || []).forEach(function (ch) { shareOld += wts[ch] || 0; });
    var chf = shareOld > 0 ? shareNew / shareOld : 1;
    base = { lo: base.lo * chf, mid: base.mid * chf, hi: base.hi * chf };
    var tierNow = c.offer || 'none', tierNew = s.offer || tierNow, eff = null;
    if (tierNew !== tierNow) {
      eff = offerEffect(world, W.offerFactors(world, c.id), tierNow, tierNew, true);
      if (!eff) notes.push('There is not enough history with and without offers to say what changing the offer does.');
    }
    var target = c.goal && c.goal.type === 'revenue' ? c.goal.target : null;
    var out = finish5(world, base, target, eff);
    out.ok = true; out.unit = 'money'; out.noun = 'in revenue'; out.basis = 'history'; out.notes = notes; out.why = lf.why; out.size = lf.size;
    return out;
  };

  /* ======================= D6: what each discount depth does ======================= */
  // Fit lift(d) = A (1 - exp(-d / tau)) through (15, L15) and (25, L25); with one point, a straight line from zero.
  function fitLift(pts) {
    pts = pts.filter(function (p) { return p.d > 0 && isFinite(p.L); }).sort(function (a, b) { return a.d - b.d; });
    if (!pts.length) return null;
    if (pts.length === 1) { var q = pts[0]; return function (d) { return q.L * d / q.d; }; }
    var a = pts[0], b = pts[pts.length - 1], ratio = a.L > 0 ? b.L / a.L : NaN;
    if (!(ratio > 1) || ratio >= b.d / a.d - 1e-9) { var sl = (b.L) / b.d; return function (d) { return sl * d; }; }
    var lo = 0.5, hi = 5000, mid, rr;
    for (var i = 0; i < 60; i++) {
      mid = (lo + hi) / 2;
      rr = (1 - Math.exp(-b.d / mid)) / (1 - Math.exp(-a.d / mid));
      if (rr > ratio) lo = mid; else hi = mid;
    }
    var tau = (lo + hi) / 2, A = a.L / (1 - Math.exp(-a.d / tau));
    return function (d) { return A * (1 - Math.exp(-d / tau)); };
  }
  /* offerCurve(world, cid, opts) -> { ok, reason, basis, depths, rows:[{ depth, orders, extra, given, net, marginAfter, floorOk }], others:[tier rows],
       floorDepth, floorPct, best, price, margin, campaign, maxDepth } */
  W.offerCurve = function (world, cid, opts) {
    opts = opts || {};
    var fx = W.offerFactors(world, cid);
    if (!fx.ok) return { ok: false, reason: fx.reason, rows: [] };
    var O = MC.offers, c = camp(world, fx.campaignId), b = O.basis(world, c && c.productFocus), st = O.settings(world), floor = st.marginFloorPct;
    var real = isReal(world), meas = [];
    [['pct15', 15], ['pct25', 25]].forEach(function (x) { if (fx.mult[x[0]]) meas.push({ key: x[0], d: x[1] }); });
    if (!meas.length) return { ok: false, reason: real ? 'Not enough past campaigns at a percent discount to estimate this yet.' : 'No percent offers to learn from yet.', rows: [] };
    var maxMeas = meas[meas.length - 1].d, maxDepth = real ? maxMeas : (opts.maxDepth || 40);
    var fits = {};
    ['lo', 'mid', 'hi'].forEach(function (k) { fits[k] = fitLift(meas.map(function (m) { return { d: m.d, L: Math.log(fx.mult[m.key][k]) }; })); });
    var depths = opts.depths || [0, 5, 10, 15, 20, 25, 30, 35, 40].filter(function (d) { return d <= maxDepth; });
    var pm = b.price * b.margin, base = fx.base;
    var rows = depths.map(function (d) {
      var mu = { lo: Math.exp(fits.lo(d)), mid: Math.exp(fits.mid(d)), hi: Math.exp(fits.hi(d)) };
      var orders = { lo: base.lo * mu.lo, mid: base.mid * mu.mid, hi: base.hi * mu.hi };
      var extra = { lo: base.lo * (mu.lo - 1), mid: base.mid * (mu.mid - 1), hi: base.hi * (mu.hi - 1) };
      var g = b.price * d / 100;
      var net = { mid: extra.mid * pm - orders.mid * g, lo: extra.lo * pm - orders.hi * g, hi: extra.hi * pm - orders.lo * g };
      var x = d / 100, after = d === 0 ? b.margin : (b.margin - x) / (1 - x);
      return { depth: d, orders: orders, extra: extra, given: orders.mid * g, givenRange: { lo: orders.lo * g, hi: orders.hi * g }, net: net, marginAfter: Math.round(after * 100), floorOk: Math.round(after * 100) >= floor, measured: d === 0 || meas.some(function (m) { return m.d === d; }) };
    });
    var fl = b.margin > floor / 100 ? Math.floor(100 * (b.margin - floor / 100) / (1 - floor / 100) + 1e-9) : 0;
    var best = null;
    rows.forEach(function (r) { if (r.depth > 0 && r.floorOk && (!best || r.net.mid > best.net.mid)) best = r; });
    var others = [];
    ['freeship', 'gift'].forEach(function (k) {
      var o = fx.forecast.options.filter(function (x) { return x.key === k; })[0];
      if (o && o.orders) others.push({ key: k, label: o.label, extra: o.extra, given: o.given.mid, net: o.net, marginAfter: o.margin, floorOk: o.floorOk });
    });
    return { ok: true, basis: fx.basis, rows: rows, others: others, floorDepth: fl, floorPct: floor, best: best, price: b.price, margin: Math.round(b.margin * 100), assumed: b.assumed,
      campaign: c, base: base, maxDepth: maxDepth, audience: fx.forecast.audience, noun: fx.forecast.noun };
  };
})();
