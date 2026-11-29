/* Marketing Cloud - Campaign and offer depth for the team (Phase 7 wave 2, lane W2). No agent of its own: it gives the roles that own this area their duties, skills
   and proposals. Campaign Manager (planner): naming convention, test addresses, holdouts, blackout awareness; clones a campaign, reads its ROI; proposes offer
   decisions (start, raise, extend) that arrive in Approvals as decision cards. Budget Pacer: discount-spend caps on offers (proposes archiving a spent one).
   Data & Deliverability Steward: flags shared-code misuse. Experiment Lead: sizes an A/B/n or multivariate test. Copy Drafter: translations waiting for review.
   Every function here is a pure read of the world it is given (MC.cdepth, MC.offers); proposals are drafts the runtime checks like any other. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var assign = Object.assign;

  function CD() { return MC.cdepth; }
  function O() { return MC.offers; }
  function num(x) { return MC.fmt.num(Math.round(x)); }
  function money(x, o) { return MC.fmt.money(x, o); }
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

  /* ---------------- proposals: wrap the Campaign Manager's and Budget Pacer's decide so the runtime sees them ---------------- */
  function wrap(id, emits, make, text) {
    var d = MC.runtime && MC.runtime.def && MC.runtime.def(id);
    if (!d || d._w2) return;
    d._w2 = true;
    emits.forEach(function (t) { if (d.emits.indexOf(t) < 0) d.emits.push(t); });
    var orig = d.decide;
    d.decide = function (obs, ctx) {
      var res = orig(obs, ctx) || { proposals: [], insights: [], trace: [] }, extra = [];
      try { extra = make(ctx.world) || []; } catch (e) { if (window.console && console.error) console.error(e); }
      if (!extra.length) return res;
      return { proposals: (res.proposals || []).concat(extra), insights: res.insights || [], trace: (res.trace || []).concat([{ step: 'decide', text: text(extra) }]) };
    };
  }
  wrap('planner', ['offer/create', 'campaign/setOffer', 'offer/update'], function (w) { return O() ? O().decisionDrafts(w, 1) : []; },
    function (x) { return 'Weighed the offer on each scheduled campaign against what the audience has done before and drafted ' + plural(x.length, 'offer decision') + ' for you.'; });
  wrap('pacer', ['offer/update'], function (w) { return O() ? O().capDrafts(w) : []; },
    function (x) { return 'An offer has used its discount budget; drafted ' + plural(x.length, 'change') + ' to stop it being used again.'; });

  /* ---------------- Campaign Manager duties ---------------- */
  duty('planner', { id: 'naming', label: 'Names follow your convention', check: function (w) {
    var cd = CD(); if (!cd) return { state: 'not set up', sentence: 'Naming rules are not available.', route: 'campaigns' };
    if (!cd.convention(w)) return { state: 'ok', sentence: 'No naming convention is set. Add one under Campaigns, Templates and rules, and I will suggest names that fit it.', route: { route: 'campaigns', focus: { mode: 'rules' } } };
    var off = cd.offConvention(w);
    return off.length ? { state: 'watch', sentence: plural(off.length, 'campaign') + ' ' + (off.length === 1 ? 'doesn’t' : 'don’t') + ' follow the naming pattern. For “' + off[0].name + '” I would call it “' + off[0].suggestion + '”.', route: { route: 'campaigns', focus: { mode: 'rules' } } }
      : { state: 'ok', sentence: 'Every campaign name follows “' + cd.convention(w) + '”.', route: { route: 'campaigns', focus: { mode: 'rules' } } };
  } });
  duty('planner', { id: 'testlist', label: 'Test addresses ready before launch', check: function (w) {
    var cd = CD(); if (!cd) return { state: 'not set up', sentence: 'Test addresses are not available.', route: 'campaigns' };
    var seed = cd.seed(w), soon = (w.campaigns.order || []).map(function (id) { return w.campaigns.byId[id]; }).filter(function (c) { return c && c.status === 'scheduled' && c.channels.indexOf('email') >= 0; });
    if (!seed.length) return { state: soon.length ? 'needs you' : 'watch', sentence: soon.length ? plural(soon.length, 'scheduled email campaign') + ' go out with no test addresses to try them on first. Add a few.' : 'No test addresses yet. Add a few so every email can be tried before it goes out.', route: { route: 'campaigns', focus: { mode: 'rules' } } };
    return { state: 'ok', sentence: plural(seed.length, 'test address', 'test addresses') + ' ready for every launch check.', route: { route: 'campaigns', focus: { mode: 'rules' } } };
  } });
  duty('planner', { id: 'holdouts', label: 'Every campaign can be measured', check: function (w) {
    var cd = CD(); if (!cd) return { state: 'not set up', sentence: 'Holdouts are not available.', route: 'campaigns' };
    var none = (w.campaigns.order || []).map(function (id) { return w.campaigns.byId[id]; }).filter(function (c) { return c && !c.program && (c.status === 'draft' || c.status === 'scheduled') && cd.holdoutPct(w, c) === 0; });
    return none.length ? { state: 'watch', sentence: none[0].name + (none.length > 1 ? ' and ' + (none.length - 1) + ' more have' : ' has') + ' no holdout, so only the workspace-wide group can say what it added.', route: { route: 'campaigns', focus: { mode: 'detail', id: none[0].id, tab: 'setup' } } }
      : { state: 'ok', sentence: 'Campaigns that have not started keep a holdout, so what they add can be measured.', route: 'campaigns' };
  } });
  duty('planner', { id: 'blackouts', label: 'Plan blackouts respected', check: function (w) {
    var cd = CD(); if (!cd) return { state: 'not set up', sentence: 'Blackouts are not available.', route: 'plan' };
    var today = Math.floor(w.meta.tick / 24), now = cd.blackoutsFor(w, today, null), ahead = [];
    try { MC.plan.state(w).holds.forEach(function (h) { if (h.kind === 'blackout' && h.fromDay > today && h.fromDay <= today + 14) ahead.push(h); }); } catch (e) { /* plan optional */ }
    if (now.length) return { state: 'watch', sentence: 'Blackout “' + now[0].label + '” is on. Nothing sends, and agents don’t change paid ad spend until it ends.', route: 'plan' };
    if (ahead.length) return { state: 'ok', sentence: 'Blackout “' + ahead[0].label + '” starts ' + MC.time.dayLabel(ahead[0].fromDay, { style: 'short' }) + '. Agents will hold paid ad spend changes then.', route: 'plan' };
    return { state: 'ok', sentence: 'No blackout is on or coming in the next two weeks.', route: 'plan' };
  } });
  duty('planner', { id: 'offer-decisions', label: 'Offers on scheduled campaigns', check: function (w) {
    if (!O()) return { state: 'not set up', sentence: 'Offers are not available.', route: 'campaigns' };
    var n = O().decisionDrafts(w, 3).length;
    return n ? { state: 'watch', sentence: plural(n, 'offer decision') + ' ' + (n === 1 ? 'is' : 'are') + ' ready: I weigh each offer against what the audience has done before.', route: { route: 'campaigns', focus: { mode: 'offers' } } }
      : { state: 'ok', sentence: 'No scheduled campaign would clearly do better with a different offer.', route: { route: 'campaigns', focus: { mode: 'offers' } } };
  } });

  /* ---------------- Budget Pacer, Steward, Copy Drafter duties ---------------- */
  duty('pacer', { id: 'offer-caps', label: 'Discount budgets on offers', check: function (w) {
    if (!O()) return { state: 'not set up', sentence: 'Offers are not available.', route: 'campaigns' };
    var capped = O().list(w).filter(function (o) { return o.status === 'active' && o.budgetCap; }), over = O().capsOver(w);
    if (!capped.length) return { state: 'ok', sentence: 'No offer has a discount budget. Set one on an offer and I will watch what it gives away.', route: { route: 'campaigns', focus: { mode: 'offers' } } };
    var hit = over.filter(function (x) { return x.cap.level === 'over'; })[0];
    if (hit) return { state: 'needs you', sentence: hit.offer.name + ' has given away about ' + money(hit.cap.spent, { compact: true }) + ' of its ' + money(hit.cap.cap, { compact: true }) + ' discount budget.', route: { route: 'campaigns', focus: { mode: 'offers' } } };
    if (over.length) return { state: 'watch', sentence: over[0].offer.name + ' has used ' + Math.round(over[0].cap.pct * 100) + '% of its discount budget.', route: { route: 'campaigns', focus: { mode: 'offers' } } };
    return { state: 'ok', sentence: plural(capped.length, 'offer') + ' with a discount budget, all under 80% used.', route: { route: 'campaigns', focus: { mode: 'offers' } } };
  } });
  duty('steward', { id: 'code-misuse', label: 'Offer codes not being shared around', check: function (w) {
    if (!O()) return { state: 'not set up', sentence: 'Offers are not available.', route: 'campaigns' };
    var all = O().fraudAll(w), hi = all.filter(function (x) { return x.fraud.level === 'high'; })[0] || all[0];
    if (hi) return { state: hi.fraud.level === 'high' ? 'needs you' : 'watch', sentence: hi.offer.name + ': ' + hi.fraud.text, route: { route: 'campaigns', focus: { mode: 'offers' } } };
    var coded = O().list(w).filter(function (o) { return o.codes && o.codes.mode !== 'none'; });
    return { state: 'ok', sentence: coded.length ? 'Checked ' + plural(coded.length, 'offer') + ' with codes; no sign of a code being shared around.' : 'No offer has codes yet, so there is nothing to misuse.', route: { route: 'campaigns', focus: { mode: 'offers' } } };
  } });
  duty('copy', { id: 'translations', label: 'Translations waiting for you', check: function (w) {
    var cd = CD(); if (!cd) return { state: 'not set up', sentence: 'Translations are not available.', route: 'campaigns' };
    var n = 0, first = null, L = w.cdepth && w.cdepth.langs || {};
    Object.keys(L).sort().forEach(function (cid) { Object.keys(L[cid]).sort().forEach(function (loc) { if (L[cid][loc].status === 'draft' && w.campaigns.byId[cid]) { n++; if (!first) first = { cid: cid, loc: loc }; } }); });
    return n ? { state: 'watch', sentence: plural(n, 'translation') + ' drafted and waiting for your review.', route: { route: 'campaigns', focus: { mode: 'detail', id: first.cid, tab: 'setup' } } }
      : { state: 'ok', sentence: 'No translation is waiting for review.', route: 'campaigns' };
  } });

  /* ---------------- on request ---------------- */
  // Which campaign does the sentence mean? Its name in the text, else the object being looked at.
  function pick(world, text, ctx) {
    var t = low(text), best = null;
    (world.campaigns.order || []).forEach(function (id) { var c = world.campaigns.byId[id]; if (c && t.indexOf(low(c.name)) >= 0 && (!best || c.name.length > best.name.length)) best = c; });
    if (best) return best;
    var o = ctx && ctx.object;
    if (o && o.kind === 'campaign' && world.campaigns.byId[o.id]) return world.campaigns.byId[o.id];
    return null;
  }
  function chooseCampaign(world, label, filter) {
    var opts = (world.campaigns.order || []).map(function (id) { return world.campaigns.byId[id]; }).filter(function (c) { return c && !c.program && (!filter || filter(c)); }).slice(0, 6)
      .map(function (c) { return { label: c.name, note: c.status, ctx: { object: { kind: 'campaign', id: c.id } } }; });
    return { kind: 'question', text: 'Which campaign ' + label + '?', options: opts };
  }
  skill('planner', { id: 'clone', label: 'Clone this campaign',
    match: function (text) { return /\b(clone|copy|duplicate|reuse)\b/i.test(text) && /\bcampaign|for\b/i.test(text) ? 0.85 : 0; },
    run: function (world, ctx) {
      var c = pick(world, ctx && ctx.text, ctx);
      if (!c) return chooseCampaign(world, 'should I clone', function (x) { return true; });
      var pl = CD().clonePlan(world, c.id, {});
      if (!pl.ok) return { kind: 'answer', text: pl.error };
      return { kind: 'draft', text: 'I would clone “' + c.name + '” as a draft. ' + pl.summary.join(' ') + ' Swap the audience, offer or wording in Set-up before scheduling.',
        apply: { type: 'cdepth/clone', payload: { id: c.id, map: {} } }, evidence: [{ label: 'Open ' + c.name, route: 'campaigns', focus: { mode: 'detail', id: c.id, tab: 'setup' } }] };
    } });
  skill('planner', { id: 'campaign-roi', label: 'What did this campaign return?',
    match: function (text) { return /\b(roi|return on|roas|worth it|pay(ing|ed)? (for itself|off)|profit)\b/i.test(text) ? 0.85 : 0; },
    run: function (world, ctx) {
      var c = pick(world, ctx && ctx.text, ctx);
      if (!c) return chooseCampaign(world, 'do you mean', function (x) { return x.status !== 'draft'; });
      var r = CD().roi(world, c.id);
      return { kind: 'answer', text: c.name + ': ' + (r ? r.text : 'nothing to read yet.'), evidence: [{ label: 'ROI on ' + c.name, route: 'campaigns', focus: { mode: 'detail', id: c.id, tab: 'setup' } }] };
    } });
  skill('planner', { id: 'name-it', label: 'Name this to fit our convention',
    match: function (text) { return /\b(name|rename|call)\b/i.test(text) && /\b(convention|pattern|naming)\b/i.test(text) ? 0.9 : 0; },
    run: function (world) {
      var off = CD().offConvention(world);
      if (!CD().convention(world)) return { kind: 'answer', text: 'No naming convention is set yet. Set one under Campaigns, Templates and rules.', evidence: [{ label: 'Set the convention', route: 'campaigns', focus: { mode: 'rules' } }] };
      return { kind: 'answer', text: off.length ? 'These don’t follow “' + CD().convention(world) + '”: ' + off.slice(0, 4).map(function (x) { return '“' + x.name + '” could be “' + x.suggestion + '”'; }).join('; ') + '. These are suggestions; nothing is renamed until you do it.' : 'Every campaign already follows the pattern.' };
    } });
  skill('experiments', { id: 'size-test', label: 'How big does this test need to be?',
    match: function (text) { return /\b(size|sample|how (long|many|big)|power)\b/i.test(text) && /\b(test|a\/b|multivariate|experiment)\b/i.test(text) ? 0.9 : 0; },
    run: function (world, ctx) {
      var c = pick(world, ctx && ctx.text, ctx);
      if (!c) return chooseCampaign(world, 'is the test for', function (x) { return x.channels.indexOf('email') >= 0 || x.channels.indexOf('sms') >= 0 || x.channels.indexOf('push') >= 0; });
      var ch = c.channels.filter(function (x) { return MC.CH.OWNED.indexOf(x) >= 0; })[0] || 'email', arms = 3, r = CD().sizeTest(world, c.id, ch, arms, 0.15, 'click_rate');
      return { kind: 'answer', text: r.ok ? 'For ' + c.name + ' on ' + MC.CH.LABEL[ch].toLowerCase() + ' with ' + arms + ' versions: ' + r.text : 'For ' + c.name + ': ' + r.text, evidence: [{ label: 'Set up the test', route: 'campaigns', focus: { mode: 'detail', id: c.id, tab: 'setup' } }] };
    } });
  skill('copy', { id: 'translate-campaign', label: 'Translate this campaign',
    match: function (text) { return /\btranslat/i.test(text) || /\b(in|into) (spanish|french|german|portuguese|japanese)\b/i.test(text) ? 0.8 : 0; },
    run: function (world, ctx) {
      var c = pick(world, ctx && ctx.text, ctx);
      if (!c) return chooseCampaign(world, 'should I translate', function (x) { return true; });
      var n = CD().textUnits(world, c.id).length;
      return { kind: 'answer', text: 'I can draft ' + plural(n, 'line') + ' of “' + c.name + '” in another language for you to review. Choose the language in Set-up; nothing is used until you approve it.', evidence: [{ label: 'Languages for ' + c.name, route: 'campaigns', focus: { mode: 'detail', id: c.id, tab: 'setup' } }] };
    } });
  skill('steward', { id: 'code-misuse', label: 'Is anyone sharing our offer codes?',
    match: function (text) { return /\b(code|codes|coupon|promo)\b/i.test(text) && /\b(shar|abus|fraud|leak|misuse|too many|stolen|reuse)/i.test(text) ? 0.9 : 0; },
    run: function (world) {
      if (!O()) return { kind: 'answer', text: 'Offers are not available.' };
      var all = O().fraudAll(world);
      if (!all.length) { var coded = O().list(world).filter(function (o) { return o.codes && o.codes.mode !== 'none'; }); return { kind: 'answer', text: coded.length ? 'I checked ' + plural(coded.length, 'offer') + ' with codes against who they were made for, when the uses came and their total limits. Nothing looks shared around.' : 'No offer has codes yet.' }; }
      return { kind: 'answer', text: all.map(function (x) { return x.offer.name + ': ' + x.fraud.signals.map(function (s) { return s.text; }).join(' '); }).join(' '), evidence: [{ label: 'Offers', route: 'campaigns', focus: { mode: 'offers' } }] };
    } });
  skill('pacer', { id: 'offer-budgets', label: 'How much discount have we given away?',
    match: function (text) { return /\b(discount|offer)\b/i.test(text) && /\b(budget|spend|spent|given away|cost|cap)\b/i.test(text) ? 0.85 : 0; },
    run: function (world) {
      if (!O()) return { kind: 'answer', text: 'Offers are not available.' };
      var rows = O().list(world).map(function (o) { return { o: o, g: O().results(world, o.id).given, cap: O().capState(world, o.id) }; }).filter(function (x) { return x.g > 0; });
      if (!rows.length) return { kind: 'answer', text: 'No offer has given anything away yet.' };
      return { kind: 'answer', text: rows.map(function (x) { return x.o.name + ' about ' + money(x.g, { compact: true }) + (x.cap.cap ? ' of its ' + money(x.cap.cap, { compact: true }) + ' budget' : ' (no budget set)'); }).join('; ') + '.', evidence: [{ label: 'Offers', route: 'campaigns', focus: { mode: 'offers' } }] };
    } });
})();
