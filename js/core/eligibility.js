/* Marketing Cloud - MC.eligibility: who gets a message, who doesn't and why (Phase 4b, lane E).
   funnel(world, {campaignId|programId|segmentId, channel?})  the audience cut step by step down to the people who will really be sent it.
   explain(world, personIdx, campaignId)                       why one person will, will later, or will not get it.
   schedule(world, {personIdx|segmentId}, days=14)             every planned message per day across campaigns, programs and journeys, with collisions.
   Pure functions of the world (no clock, no randomness, no store writes), so the sample and a real workspace read the same way. A step either
   removes people (they are not sent this), shifts them (sent at another hour or day: quiet hours, caps, plan holds) or only informs.
   Contact details never appear: people are shown as their display name and id only. The rules mirror the send path in js/core/sim.js
   (trySend), so what this says is what the simulator, or the real outbox, does. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var E = MC.eligibility = MC.eligibility || {};

  function T() { return MC.time; }
  function GR() { return MC.guardrails; }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function num(n) { return MC.fmt && MC.fmt.num ? MC.fmt.num(Math.round(n)) : String(Math.round(n)); }
  function pct(x) { return Math.round(x * 100) + '%'; }
  function camp(world, id) { return world.campaigns && world.campaigns.byId && world.campaigns.byId[id]; }
  function today(world) { return Math.floor(world.meta.tick / 24); }
  function chWord(ch) { return ({ email: 'email', sms: 'SMS', push: 'push', social: 'social ads', web: 'web ads' })[ch] || ch; }
  function hourText(h) { return MC.fmt && MC.fmt.hour ? MC.fmt.hour(h) : (h < 10 ? '0' : '') + h + ':00'; }
  function fnv(s) { return MC.util.fnv1a(s); }
  function bitsOf(world, segId) {
    try { return segId && MC.segments && MC.segments.members ? MC.segments.members(world, segId) : null; } catch (e) { return null; }
  }
  // A person as shown on screen: display name and id. Never an address or number.
  function mask(world, i) {
    var P = world.profiles;
    return (P.name && P.name[i] ? String(P.name[i]).replace(/[^\s@]+@[^\s@]+/g, 'an email address') : 'Customer') + ' · ' + P.id[i];
  }
  E.mask = mask;

  /* ---------------- the rules in one place ---------------- */
  var STEPS = [
    { id: 'audience', label: 'In the audience' },
    { id: 'reach', label: 'Opted in on this channel' },
    { id: 'consent', label: 'Still subscribed' },
    { id: 'suppress', label: 'Not excluded or resting' },
    { id: 'caps', label: 'Under the daily cap' },
    { id: 'quiet', label: 'Outside quiet hours' },
    { id: 'freq', label: 'Under the weekly limit' },
    { id: 'holdout', label: 'Not in a holdout' },
    { id: 'final', label: 'Will be sent' }
  ];
  E.STEPS = STEPS.map(function (s) { return { id: s.id, label: s.label }; });

  function holdoutPct(world, c) {
    if (c && typeof c.holdoutPct === 'number') return c.holdoutPct;
    return (world.guardrails && typeof world.guardrails.holdoutPct === 'number') ? world.guardrails.holdoutPct : 10;
  }
  function planHolds(world, c, day) {
    try { return MC.plan && MC.plan.holdsFor && c ? MC.plan.holdsFor(world, c, day) : []; } catch (e) { return []; }
  }
  function dr(a, b) { return T().dayLabel(a, { style: 'short' }) + (b !== a ? ' to ' + T().dayLabel(b, { style: 'short' }) : ''); }

  // Everything the checks need, read once.
  function prep(world, spec) {
    spec = spec || {};
    var c = null, subject = null, segIds = [], excIds = [];
    var cid = spec.campaignId || spec.programId;
    if (cid) {
      c = camp(world, cid);
      if (!c) return { error: 'That campaign no longer exists.' };
      segIds = [c.segmentId].concat(c.include || []).filter(Boolean);
      excIds = (c.suppress || []).slice();
      subject = { kind: c.program ? 'program' : 'campaign', id: c.id, name: c.name };
    } else if (spec.segmentId) {
      var sg = world.segments && world.segments.byId[spec.segmentId];
      if (!sg) return { error: 'That segment no longer exists.' };
      segIds = [spec.segmentId];
      subject = { kind: 'segment', id: sg.id, name: sg.name };
    } else return { error: 'Pick a campaign, program or audience.' };
    var ch = spec.channel;
    if (!ch) ch = c ? (c.channels.filter(function (x) { return MC.CH.OWNED.indexOf(x) >= 0; })[0] || c.channels[0]) : 'email';
    if (!ch || MC.CH.IDX[ch] === undefined) ch = 'email';
    var P = world.profiles, n = P.n, inc = new Uint8Array(n), exc = new Uint8Array(n), k, i, b;
    for (k = 0; k < segIds.length; k++) { b = bitsOf(world, segIds[k]); if (b) for (i = 0; i < n; i++) if (b[i]) inc[i] = 1; }
    for (k = 0; k < excIds.length; k++) { b = bitsOf(world, excIds[k]); if (b) for (i = 0; i < n; i++) if (b[i]) exc[i] = 1; }
    var g = world.guardrails || {}, G = GR(), owned = MC.CH.OWNED.indexOf(ch) >= 0, quiet = g.quiet || { start: 21, end: 8, channels: ['sms', 'push'] };
    var tick = world.meta.tick, d = Math.floor(tick / 24), cls = c ? c : { channels: [ch] };
    var sh = c && c.sendHour ? c.sendHour[ch] : undefined;
    return {
      world: world, c: c, subject: subject, ch: ch, owned: owned, bit: MC.CH.BIT[ch], ci: MC.CH.IDX[ch], inc: inc, exc: exc,
      tick: tick, day: d, quiet: quiet, quietOn: owned && (quiet.channels || []).indexOf(ch) >= 0, tz: G.tzOffsets(world),
      capCtx: c ? G.capContext(world, c) : { limit: G.caps(world).marketing, cls: 'marketing', clsOf: [], rules: G.rulesFor(G.capRules(world), 'marketing'), bypass: [] },
      freq: ((g.freqCap || { email: 4, sms: 2, push: 5 })[ch]) || 99, sendHour: sh, hold: holdoutPct(world, c), uh: universalHold(world),
      holds: c ? planHolds(world, cls, d) : []
    };
  }
  function universalHold(world) {
    try { return MC.sim && MC.sim.universalHoldoutBits ? MC.sim.universalHoldoutBits(world) : null; } catch (e) { return null; }
  }
  // The hour this person would be sent at on this channel (workspace hours), or null when the campaign has no hour of its own.
  function hourFor(x, i) {
    var P = x.world.profiles, sh = x.sendHour;
    if (sh === 'adaptive') return P.bestHr ? P.bestHr[i] % 24 : 10;
    return isNum(sh) ? sh : 10;
  }
  // The first rule that stops this person, or null; plus whether quiet hours will move the hour.
  function check(x, i) {
    var P = x.world.profiles, r = { stop: null, shift: false, hour: null };
    if (!x.inc[i]) { r.stop = 'audience'; return r; }
    if (!(P.consent[i] & x.bit)) { r.stop = 'reach'; return r; }
    if (P.unsub[i] & x.bit) { r.stop = 'consent'; return r; }
    if (x.exc[i] || (x.owned && P.supUntil[i * 3 + x.ci] > x.tick)) { r.stop = 'suppress'; return r; }
    if (x.owned && ((x.capCtx.limit > 0 && GR().capHit(x.capCtx, P, i, x.day)) || (x.capCtx.rules.length && GR().ruleHit(x.capCtx, x.capCtx.rules, P, i, x.tick, x.ci)))) { r.stop = 'caps'; return r; }   // N5: rolling-window rules count too
    if (x.quietOn) {
      var h = hourFor(x, i);
      if (GR().inQuietFor(h, x.tz[i], x.quiet)) { r.shift = true; r.hour = GR().clampHour(h, x.tz[i], x.quiet); }
    }
    if (x.owned) {
      var s7 = 0, base = i * 21 + x.ci * 7;
      for (var q = 0; q < 7; q++) s7 += P.sent7[base + q];
      if (s7 >= x.freq) { r.stop = 'freq'; return r; }
    }
    if (x.owned && ((x.uh && x.uh[i]) || (x.c && (fnv(P.id[i] + '|' + x.c.id) % 100) < x.hold))) { r.stop = 'holdout'; return r; }
    return r;
  }

  /* ---------------- D1: the funnel ---------------- */
  function ruleText(x, id) {
    var w = x.world, c = x.c, chn = chWord(x.ch), g = w.guardrails || {};
    switch (id) {
      case 'audience': return c ? 'The audience segment, plus any extra segments added to this ' + (x.subject.kind === 'program' ? 'program' : 'campaign') + '.' : 'Everyone in this segment today.';
      case 'reach': return x.owned ? 'Only people who opted in to ' + chn + ' can be messaged on it.' : 'Ads reach people who agreed to ads.';
      case 'consent': return 'People who unsubscribed from ' + chn + ' are never sent it. This cannot be turned off.';
      case 'suppress': return x.owned ? 'Segments you excluded, and people an agent is resting for a few days to protect them from too many messages.' : 'Segments you excluded.';
      case 'caps': return !x.owned ? 'Daily caps count email, SMS and push only.' : x.capCtx.limit > 0 ? 'No more than ' + x.capCtx.limit + ' ' + x.capCtx.cls + ' message' + (x.capCtx.limit === 1 ? '' : 's') + ' a person a day. Anyone at the cap goes tomorrow.' : 'No daily cap is set, so nobody is held back here.';
      case 'quiet': return x.quietOn ? 'No ' + chn + ' between ' + hourText(x.quiet.start) + ' and ' + hourText(x.quiet.end) + (GR().caps(w).tz === 'recipient' ? ' in each person’s time zone' : '') + '. Those messages move to the first hour after, none are dropped.' : chWord(x.ch).replace(/^./, function (m) { return m.toUpperCase(); }) + ' is not held for quiet hours.';
      case 'freq': return x.owned ? 'No more than ' + x.freq + ' ' + chn + ' messages a person in 7 days, across every campaign.' : 'Weekly limits apply to email, SMS and push.';
      case 'holdout': return x.owned ? (x.c ? x.hold : 0) + '% of this audience are kept out on purpose so we can measure what the messages add, and ' + ((w.meta && typeof w.meta.universalHoldoutPct === 'number') ? w.meta.universalHoldoutPct : 5) + '% of everyone never gets marketing at all.' : 'Holdouts apply to email, SMS and push.';
      case 'final': return 'What is left is who this goes to.';
    }
    return '';
  }
  var VERB = { reach: 'have not opted in', consent: 'unsubscribed', suppress: 'are excluded or resting', caps: 'are at their daily cap', freq: 'hit the weekly limit', holdout: 'are in a holdout' };

  E.funnel = function (world, spec) {
    var x = prep(world, spec);
    if (x.error) return { ok: false, error: x.error };
    var P = world.profiles, n = P.n, i, k;
    var removed = {}, ex = {}, shifted = 0, shiftEx = [], total = 0, sendable = 0;
    STEPS.forEach(function (s) { removed[s.id] = 0; ex[s.id] = []; });
    for (i = 0; i < n; i++) {
      if (x.inc[i]) total++;
      var r = check(x, i);
      if (r.stop) {
        if (r.stop !== 'audience') { removed[r.stop]++; if (ex[r.stop].length < 3) ex[r.stop].push(mask(world, i)); }
        continue;
      }
      sendable++;
      if (r.shift) { shifted++; if (shiftEx.length < 3) shiftEx.push(mask(world, i) + ' at ' + hourText(r.hour)); }
    }
    var holds = x.holds, planStop = holds.length > 0 && holds.some(function (h) { return h.kind === 'blackout'; });
    var left = total, steps = [];
    STEPS.forEach(function (s) {
      if (s.id === 'audience') { steps.push({ id: s.id, label: 'Audience', kind: 'start', count: total, removed: 0, shifted: 0, pct: total ? 1 : 0, rule: ruleText(x, s.id), examples: [] }); return; }
      if (s.id === 'final') {
        steps.push({ id: 'final', label: 'Will be sent', kind: 'final', count: sendable, removed: 0, shifted: 0, pct: total ? sendable / total : 0, rule: ruleText(x, 'final'), examples: [] });
        return;
      }
      if (s.id === 'quiet') {
        steps.push({ id: 'quiet', label: 'Quiet hours', kind: 'shift', count: left, removed: 0, shifted: shifted, pct: total ? left / total : 0, rule: ruleText(x, 'quiet'), examples: shiftEx });
        return;
      }
      left -= removed[s.id];
      steps.push({ id: s.id, label: s.id === 'reach' ? 'Reachable on ' + chWord(x.ch) : s.id === 'consent' ? 'Consent' : s.id === 'suppress' ? 'Exclusions and rests' : s.id === 'caps' ? 'Daily caps' : s.id === 'freq' ? 'Weekly limit' : 'Holdout',
        kind: 'remove', count: left, removed: removed[s.id], shifted: 0, pct: total ? left / total : 0, rule: ruleText(x, s.id), examples: ex[s.id] });
    });
    if (holds.length) {
      var h0 = holds[0];
      steps.push({ id: 'plan', label: planStop ? 'Blackout in the plan' : 'Hold in the plan', kind: 'hold', count: planStop ? 0 : sendable, removed: 0, shifted: planStop ? sendable : 0, pct: planStop ? 0 : (total ? sendable / total : 0),
        rule: (planStop ? 'Blackout “' + h0.label + '” (' + dr(h0.fromDay, h0.toDay) + '): nothing sends then. Today’s sends wait until it ends.' : 'Hold “' + h0.label + '” (' + dr(h0.fromDay, h0.toDay) + '): nothing goes out until you release it.'), examples: [] });
    }
    var f = {
      ok: true, subject: x.subject, channel: x.ch, channelLabel: chWord(x.ch), tick: x.tick, day: x.day, real: !!(world.meta && world.meta.real),
      audience: total, sendable: sendable, shifted: shifted, held: holds.map(function (h) { return { id: h.id, kind: h.kind, label: h.label, fromDay: h.fromDay, toDay: h.toDay }; }), steps: steps, notes: []
    };
    f.notes = notes(world, x, f);
    f.sentence = total === 0 ? 'Nobody is in this audience yet.' : sendable === total ? 'Everyone in the audience can be sent this.'
      : num(sendable) + ' of ' + num(total) + ' people (' + pct(sendable / total) + ') will be sent this on ' + chWord(x.ch) + '.';
    return f;
  };

  // The agent's read of surprises, each with a one-click decision where an action exists.
  function notes(world, x, f) {
    var out = [], total = f.audience, c = x.c;
    if (!total) return out;
    var by = {}; f.steps.forEach(function (s) { by[s.id] = s; });
    var movable = c && !c.program && (c.status === 'draft' || c.status === 'scheduled') && c.startTick > x.tick;
    function stagger(id) {
      if (!movable) return null;
      return { label: 'Move it a day later', type: 'campaign/setDates', payload: { id: c.id, startTick: c.startTick + 24, endTick: c.endTick + 24 } };
    }
    ['caps', 'freq'].forEach(function (id) {
      var s = by[id];
      if (s && s.removed / total >= 0.15) {
        out.push({ id: id, tone: 'warn', text: (id === 'caps' ? 'Daily caps' : 'The weekly limit') + ' hold back ' + pct(s.removed / total) + ' of this audience (' + num(s.removed) + ' people).' + (movable ? ' Move it a day?' : ' They go as soon as they are under it.'), fix: stagger(id) });
      }
    });
    if (by.reach && by.reach.removed / total >= 0.4) {
      out.push({ id: 'reach', tone: 'warn', text: 'Only ' + pct(1 - by.reach.removed / total) + ' of this audience opted in to ' + chWord(x.ch) + '. Another channel may reach more of them.', fix: null });
    }
    if (by.quiet && by.quiet.shifted / total >= 0.25) {
      out.push({ id: 'quiet', tone: 'info', text: 'Quiet hours move ' + pct(by.quiet.shifted / total) + ' of ' + chWord(x.ch) + ' sends to the morning. Nobody is dropped.', fix: null });
    }
    if (by.holdout && by.holdout.removed / total >= 0.2) {
      out.push({ id: 'holdout', tone: 'info', text: pct(by.holdout.removed / total) + ' are in a holdout, more than usual. They are kept out on purpose to measure results.', fix: null });
    }
    if (by.suppress && by.suppress.removed / total >= 0.25) {
      out.push({ id: 'suppress', tone: 'warn', text: pct(by.suppress.removed / total) + ' are excluded or resting. Check the exclusions are what you meant.', fix: null });
    }
    if (f.sendable === 0 && !out.length) out.push({ id: 'none', tone: 'warn', text: 'Nobody would be sent this. Check the audience and channel.', fix: null });
    if (f.held.length) out.push({ id: 'plan', tone: 'warn', text: 'The plan has a ' + f.held[0].kind + ' “' + f.held[0].label + '” today, so nothing goes out until it ends.', fix: null });
    return out;
  }

  /* ---------------- one person ---------------- */
  // Why this person will, will later, or will not get this campaign. Used by the customer view.
  E.explain = function (world, personIdx, campaignId, opts) {
    var P = world.profiles, i = personIdx;
    if (!P || !(i >= 0 && i < P.n)) return { ok: false, error: 'That person is not in this workspace.' };
    var c = camp(world, campaignId);
    if (!c) return { ok: false, error: 'That campaign no longer exists.' };
    var x = prep(world, { campaignId: campaignId, channel: opts && opts.channel });
    if (x.error) return { ok: false, error: x.error };
    var r = check(x, i), chn = chWord(x.ch), ids = ['audience', 'reach', 'consent', 'suppress', 'caps', 'quiet', 'freq', 'holdout'], reasons = [], seen = false;
    var texts = {
      audience: ['They are in the audience.', 'They are not in this campaign’s audience.'],
      reach: ['They opted in to ' + chn + '.', 'They have not opted in to ' + chn + ', so they cannot be sent it.'],
      consent: ['They are still subscribed to ' + chn + '.', 'They unsubscribed from ' + chn + '.'],
      suppress: ['They are not excluded or resting.', x.exc[i] ? 'They are in a segment this campaign excludes.' : 'An agent is resting them from ' + chn + ' until ' + T().stampLabel(P.supUntil[i * 3 + x.ci]) + ' to protect them from too many messages.'],
      caps: ['They are under the daily cap.', 'They have already had ' + x.capCtx.limit + ' ' + x.capCtx.cls + ' message' + (x.capCtx.limit === 1 ? '' : 's') + ' today, so this goes tomorrow.'],
      quiet: [r.shift ? 'Their send time falls in quiet hours, so it moves to ' + hourText(r.hour) + '.' : 'Their send time is outside quiet hours.', ''],
      freq: ['They are under the weekly limit.', 'They have reached the limit of ' + x.freq + ' ' + chn + ' messages in 7 days, so this waits.'],
      holdout: ['They are not in a holdout.', 'They are in a holdout: kept out on purpose so we can measure what the messages add.']
    };
    var later = { caps: 1, freq: 1 };
    ids.forEach(function (id) {
      var failed = r.stop === id, skipped = seen && !failed;
      if (failed) seen = true;
      reasons.push({ id: id, label: STEPS.filter(function (s) { return s.id === id; })[0].label, pass: failed ? false : (id === 'quiet' && r.shift ? 'shift' : true), text: failed ? texts[id][1] : (skipped ? '' : texts[id][0]), checked: !skipped });
    });
    // Plan holds apply to everyone the same way.
    if (x.holds.length) {
      var bo = x.holds.some(function (h) { return h.kind === 'blackout'; });
      reasons.push({ id: 'plan', label: 'Plan', pass: 'shift', checked: true, text: (bo ? 'A blackout' : 'A hold') + ' “' + x.holds[0].label + '” is in the plan today, so sends wait until it ends.' });
    }
    var verdict = r.stop ? (later[r.stop] ? 'later' : 'no') : (x.holds.length || r.shift ? 'later' : 'yes');
    var en = world.enroll && world.enroll[campaignId], state = 'not', st = en ? en.step[i] : -9;
    if (en && st >= 0) state = 'in'; else if (en && st === -1) state = 'waiting'; else if (en && st <= -2) state = 'done';
    var headline;
    if (c.status === 'draft' || c.status === 'scheduled') headline = verdict === 'no' ? 'They will not get “' + c.name + '”: ' + failText(r.stop, reasons) : 'They would get “' + c.name + '” when it starts' + (verdict === 'later' ? ', with a delay' : '') + '.';
    else if (verdict === 'no') headline = 'They will not get “' + c.name + '”: ' + failText(r.stop, reasons);
    else if (verdict === 'later') headline = 'They will get “' + c.name + '”, just not yet: ' + (r.stop ? failText(r.stop, reasons) : x.holds.length ? 'the plan has a ' + x.holds[0].kind + ' today.' : 'quiet hours move it to ' + hourText(r.hour) + '.');
    else headline = 'They will get “' + c.name + '” on ' + chn + '.';
    return { ok: true, idx: i, person: mask(world, i), campaignId: campaignId, campaignName: c.name, channel: x.ch, channelLabel: chn, verdict: verdict, headline: headline, reasons: reasons,
      stop: r.stop, hour: r.shift ? r.hour : hourFor(x, i), enrolled: state, status: c.status };
  };
  function failText(stop, reasons) {
    var r = reasons.filter(function (q) { return q.id === stop; })[0];
    return r ? r.text.replace(/^They /, 'they ').replace(/^An agent/, 'an agent') : 'they are not eligible.';
  }

  /* ---------------- D3: the schedule ---------------- */
  function jumpTo(steps, id) { for (var k = 0; k < steps.length; k++) if (steps[k].id === id) return steps[k]; return null; }
  function entryOf(steps) { for (var k = 0; k < steps.length; k++) if (steps[k].type === 'entry') return steps[k]; return steps[0] || null; }
  // The next whole hour at or after tick t that falls on hour-of-day hr.
  function atHour(t, hr) { var d = Math.floor(t / 24), tt = d * 24 + hr; return tt >= t ? tt : tt + 24; }

  // Walk one person through one campaign's journey from a start tick: the messages they would get, with timing. Estimates (maybe) follow the first branch.
  function walk(world, c, steps, i, startTick, startStep, ctx) {
    var out = [], t = startTick, s = startStep ? jumpTo(steps, startStep) : entryOf(steps), maybe = false, guard = 0, P = world.profiles;
    var G = GR();
    while (s && guard++ < 40) {
      if (s.type === 'wait') { t += Math.max(1, s.waitH | 0); s = jumpTo(steps, s.next); }
      else if (s.type === 'waitUntil') {
        var u = s.until || {};
        if (u.kind === 'hour') { t = atHour(t + 1, u.hour | 0); } else { t += Math.max(1, s.maxH | 0); maybe = true; }
        s = jumpTo(steps, s.timeout !== undefined ? s.timeout : s.next);
      } else if (s.type === 'send') {
        var ch = s.channel;
        if (MC.CH.OWNED.indexOf(ch) >= 0 && c.channels.indexOf(ch) >= 0) {
          var sh = c.sendHour && c.sendHour[ch], hr, tt = t, shifted = null;
          if (sh === 'adaptive') hr = P.bestHr ? P.bestHr[i] % 24 : 10; else if (isNum(sh)) hr = sh; else hr = null;
          if (hr !== null) { var cur = ((t % 24) + 24) % 24; if (!(((cur - hr + 24) % 24) < 3)) tt = atHour(t, hr); }
          if ((ctx.quiet.channels || []).indexOf(ch) >= 0) {
            var off = ctx.tz[i], lh = ((tt % 24) + 24) % 24, guard2 = 0;
            while (G.inQuietFor(lh, off, ctx.quiet) && guard2++ < 24) { tt++; lh = ((tt % 24) + 24) % 24; shifted = 'quiet'; }
          }
          t = tt;
          out.push({ tick: t, channel: ch, campaignId: c.id, stepId: s.id, maybe: maybe, shifted: shifted });
        }
        s = jumpTo(steps, s.next);
      } else if (s.type === 'entry' || s.type === 'update') s = jumpTo(steps, s.next);
      else if (s.type === 'exit') break;
      else {
        // Branching: we cannot know which way they will go, so follow the likeliest edge and say so.
        var edges = MC.journey && MC.journey.edges ? MC.journey.edges(s).filter(function (e) { return e.to; }) : [];
        var pick = edges[0];
        if (s.type === 'decide' && s.rule && s.rule.kind === 'bestChannel') {
          var bc = MC.CH.OWNED[P.bestCh ? P.bestCh[i] : 0];
          pick = edges.filter(function (e) { return e.key === 'br:' + bc; })[0] || pick;
        } else maybe = true;
        s = pick ? jumpTo(steps, pick.to) : null;
      }
    }
    return out;
  }

  function personMessages(world, camps, i, ctx) {
    var msgs = [], now = world.meta.tick, nextDay = (Math.floor(now / 24) + 1) * 24;
    camps.forEach(function (cc) {
      var c = cc.c, steps = c.journey && c.journey.steps;
      if (!steps || !steps.length) return;
      var En = world.enroll && world.enroll[c.id], st = En ? En.step[i] : -9, ms;
      if (En && st >= 0) {
        if (En.ctl[i]) return;
        ms = walk(world, c, steps, i, Math.max(now, En.due[i]), steps[st] && steps[st].id, ctx);
      } else if (c.program) return;
      else if (!cc.bits[i] || (En && st <= -2)) return;
      else if (ctx.uh && ctx.uh[i]) return;
      else if ((fnv(world.profiles.id[i] + '|' + c.id) % 100) < holdoutPct(world, c)) return;
      else ms = walk(world, c, steps, i, c.status === 'scheduled' ? c.startTick : nextDay, null, ctx);
      ms.forEach(function (m) { m.program = !!c.program; msgs.push(m); });
    });
    return msgs;
  }

  // Which campaigns could message people over the next days.
  function planned(world) {
    var out = [], bitsC = {};
    (world.campaigns.order || []).forEach(function (id) {
      var c = camp(world, id);
      if (!c || (c.status !== 'live' && c.status !== 'scheduled')) return;
      var inc = [c.segmentId].concat(c.include || []).filter(Boolean), exc = c.suppress || [], n = world.profiles.n, bits = new Uint8Array(n), k, i, b;
      for (k = 0; k < inc.length; k++) { b = bitsOf(world, inc[k]); if (b) for (i = 0; i < n; i++) if (b[i]) bits[i] = 1; }
      for (k = 0; k < exc.length; k++) { b = bitsOf(world, exc[k]); if (b) for (i = 0; i < n; i++) if (b[i]) bits[i] = 0; }
      out.push({ c: c, bits: bits });
    });
    return out;
  }

  // Move a send out of a blackout or hold day to the first day after it, as the send path does.
  function afterHolds(world, c, tick) {
    var d = Math.floor(tick / 24), guard = 0, moved = false;
    while (planHolds(world, c, d).length && guard++ < 60) { d++; moved = true; }
    return moved ? d * 24 + (((tick % 24) + 24) % 24) : tick;
  }

  // schedule(world, {personIdx} | {segmentId}, days) -> { days: [{day, label, dow, items, count, people, over, level}], collisions, fixes, ... }
  E.schedule = function (world, who, days) {
    who = who || {};
    days = days > 0 ? Math.min(60, Math.floor(days)) : 14;
    var P = world.profiles, d0 = today(world), g = world.guardrails || {}, G = GR();
    var camps = planned(world), ctx = { quiet: g.quiet || { start: 21, end: 8, channels: ['sms', 'push'] }, tz: G.tzOffsets(world), uh: universalHold(world) };
    var limit = Math.max(G.caps(world).marketing, 0), threshold = limit > 0 ? limit : 1;
    var perDay = [], names = {}, byCamp = {};
    camps.forEach(function (cc) { names[cc.c.id] = cc.c.name; });
    var d, k;
    for (d = 0; d < days; d++) perDay.push({ day: d0 + d, offset: d, items: {}, people: 0, sends: 0, overPeople: 0, list: [] });
    var members = [], sampled = false, memberTotal = 0, scale = 1;
    if (isNum(who.personIdx)) {
      if (!(who.personIdx >= 0 && who.personIdx < P.n)) return { ok: false, error: 'That person is not in this workspace.' };
      members = [who.personIdx]; memberTotal = 1;
    } else if (who.segmentId) {
      var b = bitsOf(world, who.segmentId);
      if (!b) return { ok: false, error: 'That segment no longer exists.' };
      var all = []; for (k = 0; k < P.n; k++) if (b[k]) all.push(k);
      memberTotal = all.length;
      var cap = 600, stepN = all.length > cap ? all.length / cap : 1;
      if (stepN > 1) { sampled = true; for (k = 0; k < cap; k++) members.push(all[Math.floor(k * stepN)]); } else members = all;
      scale = members.length ? memberTotal / members.length : 1;
    } else return { ok: false, error: 'Pick a person or an audience.' };

    var peopleMsgs = 0, overall = { people: 0 };
    members.forEach(function (i) {
      var ms = personMessages(world, camps, i, ctx), seen = {};
      ms.forEach(function (m) {
        var c = camp(world, m.campaignId);
        var tk = afterHolds(world, c, m.tick);
        if (tk !== m.tick) { m.tick = tk; m.shifted = 'plan'; }
        m.day = Math.floor(m.tick / 24); m.hour = ((m.tick % 24) + 24) % 24;
      });
      ms.sort(function (a, b2) { return a.tick - b2.tick || (a.campaignId < b2.campaignId ? -1 : 1); });
      var cnt = {};
      ms.forEach(function (m) {
        var o = m.day - d0;
        if (o < 0 || o >= days) return;
        var row = perDay[o];
        cnt[o] = (cnt[o] || 0) + 1; peopleMsgs++;
        row.sends += 1;
        var key = m.campaignId + '|' + m.channel, it = row.items[key];
        if (!it) it = row.items[key] = { campaignId: m.campaignId, name: names[m.campaignId] || m.campaignId, channel: m.channel, program: m.program, count: 0, hour: m.hour, maybe: m.maybe, shifted: m.shifted || null };
        it.count++;
        if (isNum(who.personIdx)) row.list.push({ tick: m.tick, hour: m.hour, channel: m.channel, campaignId: m.campaignId, name: names[m.campaignId] || m.campaignId, program: m.program, maybe: m.maybe, shifted: m.shifted || null });
        seen[o] = 1;
      });
      Object.keys(seen).forEach(function (o) { perDay[o].people++; if (cnt[o] > threshold) perDay[o].overPeople++; });
    });
    var out = perDay.map(function (r) {
      var items = Object.keys(r.items).map(function (kx) { return r.items[kx]; }).sort(function (a, b2) { return b2.count - a.count || (a.name < b2.name ? -1 : 1); });
      if (sampled || members.length > 1) items.forEach(function (it) { it.count = Math.round(it.count * scale); });
      var people = Math.round(r.people * scale), over = Math.round(r.overPeople * scale);
      var one = isNum(who.personIdx), n = one ? r.sends : 0;
      var level = one ? (n > threshold ? 'over' : n > 0 && n === threshold && threshold > 1 ? 'busy' : n > 0 ? 'ok' : 'none') : (over > 0 && over >= 0.1 * Math.max(people, 1) ? 'over' : over > 0 ? 'busy' : people ? 'ok' : 'none');
      return { day: r.day, offset: r.offset, label: T().dayLabel(r.day, { style: 'short' }), dow: T().dowOfDay(r.day), items: items, messages: one ? r.list.sort(function (a, b2) { return a.tick - b2.tick; }) : [], count: one ? n : items.reduce(function (s, it) { return s + it.count; }, 0), people: one ? (n ? 1 : 0) : people, overPeople: one ? (n > threshold ? 1 : 0) : over, level: level, blocked: planHoldsAny(world, r.day) };
    });
    var collisions = out.filter(function (r) { return r.level === 'over'; });
    var res = { ok: true, who: isNum(who.personIdx) ? { personIdx: who.personIdx, name: mask(world, who.personIdx) } : { segmentId: who.segmentId, people: memberTotal, sampled: sampled },
      from: d0, days: out, total: out.reduce(function (s, r) { return s + r.count; }, 0), threshold: threshold, cap: limit, collisions: collisions.map(function (r) { return { day: r.day, label: r.label, count: r.count, overPeople: r.overPeople }; }), fixes: [], real: !!(world.meta && world.meta.real) };
    res.fixes = fixes(world, who, res, camps);
    res.sentence = res.total === 0 ? 'Nothing is planned for ' + (isNum(who.personIdx) ? 'them' : 'this audience') + ' in the next ' + days + ' days.'
      : collisions.length ? (isNum(who.personIdx) ? 'They are due ' + collisions.length + (collisions.length === 1 ? ' day' : ' days') + ' with more than ' + threshold + ' message' + (threshold === 1 ? '' : 's') + '.' : 'Messages stack up on ' + collisions.length + (collisions.length === 1 ? ' day' : ' days') + ' for part of this audience.')
        : (isNum(who.personIdx) ? num(res.total) + (res.total === 1 ? ' message is' : ' messages are') + ' planned for them over the next ' + days + ' days, none on top of another.' : 'Nothing collides over the next ' + days + ' days.');
    return res;
  };
  function planHoldsAny(world, day) {
    try { return (MC.plan.holds(world) || []).filter(function (h) { return h.fromDay <= day && h.toDay >= day; }).map(function (h) { return { kind: h.kind, label: h.label }; }); } catch (e) { return []; }
  }

  // One-click fixes for the collisions, each a logged action that can be undone.
  function fixes(world, who, res, camps) {
    var out = [];
    if (!res.collisions.length) return out;
    var first = res.collisions[0], row = res.days.filter(function (r) { return r.day === first.day; })[0], now = world.meta.tick;
    // Stagger: move a campaign that has not started to the next day.
    var movers = [];
    res.days.forEach(function (r) { if (r.level === 'over') r.items.forEach(function (it) { if (movers.indexOf(it.campaignId) < 0) movers.push(it.campaignId); }); });
    for (var k = 0; k < movers.length && out.length < 2; k++) {
      var c = camp(world, movers[k]);
      if (c && !c.program && (c.status === 'draft' || c.status === 'scheduled') && c.startTick > now) {
        out.push({ id: 'stagger-' + c.id, kind: 'stagger', label: 'Move “' + c.name + '” a day later', type: 'campaign/setDates', payload: { id: c.id, startTick: c.startTick + 24, endTick: c.endTick + 24 } });
      }
    }
    // Exclude this audience from one of the campaigns (audience view only).
    if (who.segmentId && row) {
      var cand = row.items.filter(function (it) { var c2 = camp(world, it.campaignId); return c2 && !c2.program && c2.segmentId !== who.segmentId && (c2.suppress || []).indexOf(who.segmentId) < 0; })[0];
      if (cand) out.push({ id: 'exclude-' + cand.campaignId, kind: 'exclude', label: 'Leave this audience out of “' + cand.name + '”', type: 'campaign/suppress', payload: { id: cand.campaignId, segmentId: who.segmentId, on: true } });
    }
    // Cap: a daily cap of one stops two marketing messages on a day for anyone.
    if (!(res.cap > 0)) out.push({ id: 'cap-1', kind: 'cap', label: 'Cap marketing at 1 a day', type: 'caps/update', payload: { patch: { marketing: 1 } } });
    return out;
  }

  /* ---------------- loading the view ---------------- */
  // The view loads the first time a mount asks for it (the same way Always-on and Offers load).
  var viewLoad = null;
  E.loadView = function () {
    if (MC.views && MC.views.eligibility) return Promise.resolve();
    if (viewLoad) return viewLoad;
    var q = '?v=' + encodeURIComponent(MC.BUILD || '0');
    viewLoad = Promise.all([
      new Promise(function (ok, bad) { var sc = document.createElement('script'); sc.src = 'js/views/eligibility.js' + q; sc.onload = ok; sc.onerror = function () { viewLoad = null; bad(new Error('Could not load this view')); }; document.body.appendChild(sc); }),
      new Promise(function (ok) { var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'css/views/eligibility.css' + q; l.onload = ok; l.onerror = ok; document.head.appendChild(l); })
    ]);
    return viewLoad;
  };

  // <MC.eligibility.Mount part="Funnel" spec=${...}> or part="Collisions" who=${...} days=${14}>: loads the view on first use, then shows it.
  E.Mount = function Mount(p) {
    var R = window.React, h = MC.html;
    var st = R.useState(!!(MC.views && MC.views.eligibility)), ready = st[0], setReady = st[1], er = R.useState(null);
    R.useEffect(function () { if (!ready) E.loadView().then(function () { setReady(true); }, function (e) { er[1](String(e.message || e)); }); }, [ready]);
    if (er[0]) return h`<p role="alert">${er[0]}</p>`;
    if (!ready) return h`<p className="el-muted">Loading…</p>`;
    var V = MC.views.eligibility[p.part || 'Funnel'];
    return h`<${V} spec=${p.spec} who=${p.who} days=${p.days} bare=${p.bare} />`;
  };
})();
