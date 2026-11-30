/* Marketing Cloud - channels and lifecycle depth for the team (Phase 8 wave 2, lane P8F). No agent of its own: it gives the roles that own this area
   their duties and skills. Campaign Manager: the kind of send, staged rollouts. Lifecycle Manager: quiet hours, best channel, engagement, webhook and
   ad-audience failures. Budget Pacer: paid structure, learning, pacing. Audience Strategist: reach per channel and ad-platform sync. Experiment Lead:
   offer depths the simulator only models. Copy Drafter: the soft prompt for web push.
   Everything here is a pure read of the world it is given (MC.chx, MC.offers); a "draft" reply is a change you approve, applied as a logged action. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};

  function X() { return MC.chx; }
  function num(x) { return MC.fmt.num(Math.round(x)); }
  function plural(n, a, b) { return num(n) + ' ' + (n === 1 ? a : (b || a + 's')); }
  function low(s) { return String(s || '').toLowerCase(); }
  function duty(role, def) {
    if (MC.team && typeof MC.team.duty === 'function') MC.team.duty(role, def);
    else { var q = MC._pendingDuties = MC._pendingDuties || []; q.push({ roleId: role, def: def, id: def.id, label: def.label, check: def.check }); }
  }
  function skill(role, def) {
    if (MC.ask && typeof MC.ask.skill === 'function') MC.ask.skill(role, def);
    else { var q = MC._pendingSkills = MC._pendingSkills || []; q.push({ roleId: role, def: def, id: def.id, label: def.label, match: def.match, run: def.run }); }
  }
  function camps(w) { return (w.campaigns.order || []).map(function (id) { return w.campaigns.byId[id]; }).filter(Boolean); }
  function pickCampaign(w, text, ctx, filter) {
    var t = low(text), best = null;
    camps(w).forEach(function (c) { if ((!filter || filter(c)) && t.indexOf(low(c.name)) >= 0 && (!best || c.name.length > best.name.length)) best = c; });
    if (best) return best;
    var o = ctx && ctx.object;
    return o && o.kind === 'campaign' && w.campaigns.byId[o.id] && (!filter || filter(w.campaigns.byId[o.id])) ? w.campaigns.byId[o.id] : null;
  }
  function chooseCampaign(w, label, filter) {
    return { kind: 'question', text: 'Which campaign ' + label + '?', options: camps(w).filter(function (c) { return !c.program && (!filter || filter(c)); }).slice(0, 6).map(function (c) { return { label: c.name, note: c.status, ctx: { object: { kind: 'campaign', id: c.id } } }; }) };
  }
  function route(id, tab) { return { route: 'campaigns', focus: { mode: 'detail', id: id, tab: tab || 'budget' } }; }

  /* ---------------- Campaign Manager ---------------- */
  duty('planner', { id: 'sendkind', label: 'Every send says what kind it is', check: function (w) {
    var open = camps(w).filter(function (c) { return !c.program && (c.status === 'draft' || c.status === 'scheduled') && !c.sendKind; });
    return open.length ? { state: 'watch', sentence: plural(open.length, 'campaign') + ' ' + (open.length === 1 ? 'has' : 'have') + ' not said whether it is a one-off, recurring, triggered or transactional. “' + open[0].name + '” looks like a one-off.', route: route(open[0].id) }
      : { state: 'ok', sentence: 'Every upcoming campaign says what kind of send it is.', route: 'campaigns' };
  } });
  duty('planner', { id: 'stages', label: 'Large sends go out in stages', check: function (w) {
    var big = camps(w).filter(function (c) { return !c.program && c.status === 'scheduled' && !c.rollout && MC.offers && MC.offers.audienceOf(w, c) >= 3000 && (c.channels || []).some(function (ch) { return MC.CH.OWNED.indexOf(ch) >= 0; }); });
    return big.length ? { state: 'watch', sentence: '“' + big[0].name + '” goes to ' + num(MC.offers.audienceOf(w, big[0])) + ' people at once. I would send 10% first, read it, then release the rest; it stops if unsubscribes jump.', route: route(big[0].id) }
      : { state: 'ok', sentence: 'Large scheduled sends already go out in stages, or none is waiting.', route: 'campaigns' };
  } });
  skill('planner', { id: 'send-kind', label: 'What kind of send is this?',
    match: function (t) { return /\b(transactional|one-?off|recurring|what kind of send|kind of send)\b/i.test(t) ? 0.85 : 0; },
    run: function (w, ctx) {
      var c = pickCampaign(w, ctx && ctx.text, ctx, function (x) { return x.status === 'draft' || x.status === 'scheduled'; });
      if (!c) return chooseCampaign(w, 'do you mean', function (x) { return x.status === 'draft' || x.status === 'scheduled'; });
      var want = /transactional|order confirmation|shipping/i.test(ctx.text || '') ? 'transactional' : (/recurring|every (week|month|monday)/i.test(ctx.text || '') ? 'recurring' : (/trigger|abandon|when (they|someone)/i.test(ctx.text || '') ? 'event' : 'oneoff'));
      var k = X().SEND_KINDS.filter(function (x) { return x.id === want; })[0];
      return { kind: 'draft', text: 'I would set “' + c.name + '” as ' + k.label.toLowerCase() + '. ' + k.sentence + (want === 'transactional' ? ' That removes the audience-size and offer steps and exempts it from caps.' : ' It keeps a holdout so what it adds can be measured.'),
        apply: { type: 'chx/setSendKind', payload: { id: c.id, kind: want } }, evidence: [{ label: 'Open ' + c.name, route: 'campaigns', focus: { mode: 'detail', id: c.id, tab: 'budget' } }] };
    } });
  skill('planner', { id: 'staged', label: 'Send this to 10% first',
    match: function (t) { return /(\b10%|\bten percent|\bstaged\b|\bstage it|\bramp\b|\broll ?out\b|test it on a small|send to a small)/i.test(t) ? 0.8 : 0; },
    run: function (w, ctx) {
      var c = pickCampaign(w, ctx && ctx.text, ctx, function (x) { return !x.program && (x.status === 'draft' || x.status === 'scheduled'); });
      if (!c) return chooseCampaign(w, 'should go out in stages', function (x) { return x.status === 'draft' || x.status === 'scheduled'; });
      return { kind: 'draft', text: 'I would send “' + c.name + '” to 10% first, read it after 24 hours, then send to 50% and read again, then to everyone. It stops and asks you if more than 1% of those messaged unsubscribe. You decide each release.',
        apply: { type: 'campaign/setRollout', payload: { id: c.id, ramp: [10, 50], hours: 24, ask: true, stop: { unsubPct: 1 } } }, evidence: [{ label: 'Open ' + c.name, route: 'campaigns', focus: { mode: 'detail', id: c.id, tab: 'budget' } }] };
    } });

  /* ---------------- Lifecycle Manager ---------------- */
  duty('lifecycle', { id: 'quiet-regions', label: 'Quiet hours follow where people live', check: function (w) {
    var q = X().quietSettings(w), sms = camps(w).some(function (c) { return (c.status === 'live' || c.status === 'scheduled') && (c.channels || []).indexOf('sms') >= 0; });
    if (q.regional) return { state: 'ok', sentence: 'State quiet-hours rules are on: Texas, Florida and Oklahoma use their stricter windows.', route: { route: 'agents', focus: { tab: 'guardrails' } } };
    return { state: sms ? 'watch' : 'ok', sentence: sms ? 'Text messages are going out with the federal quiet hours only. State rules for Texas, Florida and Oklahoma are off; they are third-party summaries, so check them with counsel, then turn them on.' : 'No text campaign is live, so quiet hours by state are not needed yet.', route: { route: 'agents', focus: { tab: 'guardrails' } } };
  } });
  duty('lifecycle', { id: 'hook-errors', label: 'Webhook and ad-audience steps are healthy', check: function (w) {
    var rows = []; camps(w).forEach(function (c) { X().hookQueue(w, c.id).forEach(function (q) { rows.push({ c: c, q: q }); }); });
    return rows.length ? { state: 'needs you', sentence: plural(rows[0].q.left, 'call') + ' failed on “' + rows[0].q.label + '” in ' + rows[0].c.name + '. Check the address and retry.', route: route(rows[0].c.id, 'journey') }
      : { state: 'ok', sentence: 'No webhook or ad-audience step has failed calls waiting.', route: 'campaigns' };
  } });
  skill('lifecycle', { id: 'quiet-state-rules', label: 'Turn on quiet hours by state',
    match: function (t) { return /\bquiet hours\b/i.test(t) && /\b(state|region|texas|florida|stricter|local)\b/i.test(t) ? 0.9 : 0; },
    run: function (w) {
      var q = X().quietSettings(w);
      if (q.regional) return { kind: 'answer', text: X().quietSentence(w) };
      return { kind: 'draft', text: X().quietSentence(w) + ' I would turn the state rules on. Text and push waiting for a quiet hour are held to the next allowed hour, and quiet hours are checked before caps.', apply: { type: 'chx/setQuiet', payload: { regional: true } }, evidence: [{ label: 'Quiet hours', route: 'agents', focus: { tab: 'guardrails' } }] };
    } });
  skill('lifecycle', { id: 'going-quiet', label: 'Who is going quiet?',
    match: function (t) { return /\b(going quiet|lapsed|disengag|stopped (opening|engaging)|engagement (label|split))\b/i.test(t) ? 0.85 : 0; },
    run: function (w) {
      var e = X().engagementCounts(w, null), total = e.high + e.medium + e.low + e.lapsed;
      return { kind: 'answer', text: 'From opens and clicks over what they were sent: ' + num(e.high) + ' highly engaged, ' + num(e.medium) + ' active, ' + num(e.low) + ' going quiet and ' + num(e.lapsed) + ' lapsed, out of ' + num(total) + '. A journey can split on this with an engagement step.', evidence: [{ label: 'Audiences', route: 'audiences' }] };
    } });
  skill('lifecycle', { id: 'best-channel', label: 'Which channel would reach this person?',
    match: function (t) { return /\b(best channel|which channel|reach (him|her|them|this person))\b/i.test(t) ? 0.8 : 0; },
    run: function (w, ctx) {
      var P = w.profiles, i = ctx && ctx.object && ctx.object.kind === 'person' ? ctx.object.index : -1;
      if (!(i >= 0)) { for (var k = 0; k < P.n && i < 0; k++) if (X().engagement(P, k).clicks > 0) i = k; }
      if (i < 0) return { kind: 'answer', text: 'Nobody has engaged enough yet to say.' };
      var r = X().bestChannel(w, i, { order: ['email', 'sms', 'push'], rule: 'recent' }, null);
      return { kind: 'answer', text: r.reason + '. The rule is the channel they engage with most, then email, text and push in that order, skipping any they have not agreed to.' };
    } });

  /* ---------------- Budget Pacer ---------------- */
  duty('pacer', { id: 'learning', label: 'Paid ad sets are left to learn', check: function (w) {
    var rows = []; X().list(w, 'paid').forEach(function (o) { if (o.state === 'active') o.groups.forEach(function (g) { if (g.learning && g.learning.state === 'learning') rows.push({ o: o, g: g }); }); });
    var lim = []; X().list(w, 'paid').forEach(function (o) { o.groups.forEach(function (g) { if (g.learning && g.learning.state === 'limited') lim.push({ o: o, g: g }); }); });
    if (lim.length) return { state: 'watch', sentence: '“' + lim[0].g.name + '” did not reach ' + lim[0].g.learning.needed + ' results in ' + X().LEARN.windowDays + ' days (limited learning). Widen the audience or raise the budget.', route: lim[0].o.campaignId ? route(lim[0].o.campaignId) : 'campaigns' };
    return rows.length ? { state: 'ok', sentence: plural(rows.length, 'ad set') + ' still learning (' + rows[0].g.learning.events + ' of ' + rows[0].g.learning.needed + ' results for “' + rows[0].g.name + '”). I will not move their budget by more than ' + X().LEARN.editPct + '% while they learn.', route: rows[0].o.campaignId ? route(rows[0].o.campaignId) : 'campaigns' }
      : { state: 'ok', sentence: 'No paid ad set is in its learning phase.', route: 'campaigns' };
  } });
  skill('pacer', { id: 'paid-status', label: 'How are the ad sets doing?',
    match: function (t) { return /\b(ad sets?|ad groups?|learning phase|paid (social|search)|meta ads|google ads)\b/i.test(t) ? 0.8 : 0; },
    run: function (w) {
      var l = X().list(w, 'paid');
      if (!l.length) return { kind: 'answer', text: X().status(w, 'social').state === 'not-connected' ? 'No ad account is connected, so there is nothing to read. Connect one under Data, Sources.' : 'No paid campaign is set up yet. I can draft one from a goal.' };
      return { kind: 'answer', text: l.map(function (o) { var p = X().paceInfo(o); return o.name + ' (' + X().PLATFORMS[o.platform] + '): ' + o.groups.map(function (g) { return g.name + ' ' + (X().STATE_WORD[g.learning.state] || g.learning.state).toLowerCase() + ' ' + g.learning.events + '/' + g.learning.needed; }).join(', ') + (p.sentence ? '. ' + p.sentence : ''); }).join(' | ') };
    } });

  /* ---------------- Audience Strategist ---------------- */
  duty('audience', { id: 'ad-sync', label: 'Ad audiences are synced and big enough', check: function (w) {
    var errs = X().syncErrors(w), small = [];
    Object.keys(X().state(w).syncs).sort().forEach(function (k) { var r = X().state(w).syncs[k]; if (r.state === 'synced' && r.tooSmall) small.push(r); });
    if (errs.length) { var s = w.segments.byId[errs[0].audienceId]; return { state: 'needs you', sentence: '“' + (s ? s.name : 'An audience') + '” failed to sync to ' + X().PLATFORMS[errs[0].platform] + ': ' + errs[0].error, route: 'audiences' }; }
    if (small.length) { var s2 = w.segments.byId[small[0].audienceId]; return { state: 'watch', sentence: '“' + (s2 ? s2.name : 'An audience') + '” matched only ' + num(small[0].active) + ' people on ' + X().PLATFORMS[small[0].platform] + ', under the minimum. Adding phone as a second key raises a list by about 28%.', route: 'audiences' }; }
    return { state: 'ok', sentence: 'No ad-platform sync has failed or fallen under the minimum size.', route: 'audiences' };
  } });
  skill('audience', { id: 'reach', label: 'How many can we reach on each channel?',
    match: function (t) { return /\b(reach|can we (text|email|push|message)|how many (can|people))\b/i.test(t) && /\b(sms|text|email|push|channel|in-app|google|meta)\b/i.test(t) ? 0.8 : 0; },
    run: function (w, ctx) {
      var t = low(ctx && ctx.text), seg = null;
      (w.segments.order || Object.keys(w.segments.byId)).forEach(function (id) { var s = w.segments.byId[id]; if (s && t.indexOf(low(s.name)) >= 0 && (!seg || s.name.length > seg.name.length)) seg = s; });
      var r = X().reach(w, seg ? seg.id : null);
      return { kind: 'answer', text: (seg ? '“' + seg.name + '”' : 'Everyone') + ' is ' + num(r.total) + ' people. ' + r.rows.map(function (x) { return x.label + ' ' + num(x.n) + ' (' + Math.round(x.pct * 100) + '%)'; }).join(', ') + '. Text consent is never inferred from email consent.', evidence: [{ label: 'Audiences', route: 'audiences' }] };
    } });
  skill('audience', { id: 'sync-google', label: 'Sync an audience to Google or Meta',
    match: function (t) { return /\b(sync|send|push|upload)\b/i.test(t) && /\b(google|meta|facebook|instagram|ad platform|customer match)\b/i.test(t) ? 0.85 : 0; },
    run: function (w, ctx) {
      var t = low(ctx && ctx.text), seg = null, plat = /meta|facebook|instagram/.test(t) ? 'meta' : 'google';
      (w.segments.order || Object.keys(w.segments.byId)).forEach(function (id) { var s = w.segments.byId[id]; if (s && t.indexOf(low(s.name)) >= 0 && (!seg || s.name.length > seg.name.length)) seg = s; });
      var o = ctx && ctx.object; if (!seg && o && o.kind === 'segment' && w.segments.byId[o.id]) seg = w.segments.byId[o.id];
      if (!seg) return { kind: 'question', text: 'Which audience should go to ' + X().PLATFORMS[plat] + '?', options: (w.segments.order || []).slice(0, 6).map(function (id) { var s = w.segments.byId[id]; return { label: s.name, note: num(s.count) + ' people', ctx: { object: { kind: 'segment', id: id } } }; }) };
      var keys = ['email', 'phone'], pl = X().syncPlan(w, seg.id, plat, keys);
      return { kind: 'draft', text: 'I would sync “' + seg.name + '” to ' + X().PLATFORMS[plat] + ' using email and phone. ' + pl.text + (MC.CH && w.meta && w.meta.real ? ' This workspace has no ad account connected, so nothing will be sent.' : ''), apply: { type: 'chx/syncAudience', payload: { audienceId: seg.id, platform: plat, keys: keys } }, evidence: [{ label: 'Audiences', route: 'audiences' }] };
    } });

  /* ---------------- Experiment Lead ---------------- */
  duty('experiments', { id: 'offer-depth', label: 'Untested offer depths are measured', check: function (w) {
    var O = MC.offers, rows = camps(w).filter(function (c) { var o = c.offerId && O.get(w, c.offerId); return o && !O.exact(o) && c.status !== 'completed'; });
    return rows.length ? { state: 'watch', sentence: '“' + rows[0].name + '” uses ' + O.label(O.get(w, rows[0].offerId)) + ', a depth the model has not tested; it is modelled as the nearest one. A holdout read will show what it really adds.', route: route(rows[0].id) }
      : { state: 'ok', sentence: 'Every offer in use is a depth the model has tested, or none is untested.', route: 'campaigns' };
  } });

  /* ---------------- Copy Drafter ---------------- */
  skill('copy', { id: 'soft-prompt', label: 'Write the soft prompt for web push',
    match: function (t) { return /\b(soft prompt|permission prompt|ask (them )?to (allow|enable) (notifications|push))\b/i.test(t) || (/web push/i.test(t) && /\b(prompt|opt-?in)\b/i.test(t)) ? 0.85 : 0; },
    run: function () {
      return { kind: 'answer', text: 'Soft prompt (shown before the browser’s own, so a “not now” does not block you for good): “Get a heads-up when the gear you look at goes on sale. We send a few a month, and you can turn it off any time.” Buttons: “Yes, tell me” and “Not now”. Show it after the second visit, not on the first page.', evidence: [{ label: 'Web push health', route: 'campaigns' }] };
    } });
})();
