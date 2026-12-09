/* Marketing Cloud - MC.guardrails: the rules every agent proposal is checked against before it
   can apply, plus the campaign preflight used when a draft is scheduled and by the Campaign Manager.
   Pure functions of (world, proposal, def); no clock, no randomness, no store access. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var G = MC.guardrails = MC.guardrails || {};

  var REG = {}, ORDER = [];
  G.BASE = ['consent', 'protectDrafts', 'targetFresh', 'holdout'];

  // define(id, {label, blocking, rule?, fn(world, proposal, def) -> {pass, detail}})
  G.define = function (id, spec) {
    if (!id || !spec || typeof spec.fn !== 'function') return null;
    REG[id] = { id: id, label: spec.label || id, blocking: spec.blocking !== false, immutable: !!spec.immutable, rule: spec.rule || '', fn: spec.fn };
    if (ORDER.indexOf(id) < 0) ORDER.push(id);
    return REG[id];
  };
  G.get = function (id) { return REG[id] || null; };
  G.list = function () { return ORDER.map(function (id) { var r = REG[id]; return { id: id, label: r.label, blocking: r.blocking, immutable: r.immutable, rule: r.rule }; }); };

  // evaluate(world, proposal, def) -> [{id, label, pass, detail, blocking}] for def.guardrails ∪ BASE (in that order).
  G.evaluate = function (world, proposal, def) {
    var ids = [];
    function add(id) { if (typeof id === 'string' && ids.indexOf(id) < 0) ids.push(id); }
    ((def && def.guardrails) || []).forEach(add);
    G.BASE.forEach(add);
    var p = proposal || {};
    return ids.filter(function (id) { return REG[id]; }).map(function (id) {
      var g = REG[id], r;
      try { r = g.fn(world, p, def || {}) || {}; } catch (e) { r = { pass: false, detail: 'This check couldn’t run: ' + (e && e.message ? e.message : String(e)) + '.' }; }
      return { id: id, label: g.label, pass: !!r.pass, detail: r.detail || '', blocking: g.blocking };
    });
  };

  /* ---------------- helpers ---------------- */
  function F() { return MC.F; }
  function fmtN(n) { return MC.fmt && MC.fmt.num ? MC.fmt.num(Math.round(n)) : String(Math.round(n)); }
  function fmtPct(x) { return MC.fmt && MC.fmt.pct ? MC.fmt.pct(x, 0) : Math.round(x * 100) + '%'; }
  function fmtMoney(x) { return MC.fmt && MC.fmt.money ? MC.fmt.money(x) : '$' + Math.round(x); }
  function chName(ch) { return (MC.CH.LABEL[ch] || ch); }
  function hh(h) { return (h < 10 ? '0' : '') + h + ':00'; }
  function acts(p) { return (p && p.actions) || []; }
  function pl(a) { return (a && a.payload) || {}; }
  function camp(world, id) { return world.campaigns && world.campaigns.byId[id]; }
  function variant(world, id) { return world.variants && world.variants.byId[id]; }
  function today(world) { return Math.floor(world.meta.tick / 24); }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function sortedKeys(o) { return Object.keys(o || {}).sort(); }
  function can(P, i, bit) { return (P.consent[i] & bit) !== 0 && (P.unsub[i] & bit) === 0; }

  // Campaign ids an action touches (existing campaigns only).
  function campaignOfAction(world, a) {
    var x = pl(a), t = a && a.type || '';
    if (t.indexOf('campaign/') === 0 && t !== 'campaign/create' && typeof x.id === 'string') return x.id;
    if (t === 'variant/create' && x.variant) return x.variant.campaignId || null;
    if ((t === 'variant/setStatus' || t === 'variant/update') && variant(world, x.id)) return variant(world, x.id).campaignId;
    if (t === 'profiles/suppress' || t === 'profiles/release') return x.campaignId || null;
    return null;
  }
  function campaignIds(world, p) {
    var ids = [];
    function add(id) { if (id && camp(world, id) && ids.indexOf(id) < 0) ids.push(id); }
    var tg = p.target || {};
    if (tg.kind === 'campaign') add(tg.id);
    if (tg.kind === 'variant' && variant(world, tg.id)) add(variant(world, tg.id).campaignId);
    acts(p).forEach(function (a) { add(campaignOfAction(world, a)); });
    return ids;
  }
  function agentParams(world, p, def) {
    var o = {}, dp = (def && def.params) || {};
    sortedKeys(dp).forEach(function (k) { o[k] = dp[k] && dp[k]['default']; });
    var a = world.agents && p.agentId && world.agents.byId[p.agentId];
    if (a && a.params) sortedKeys(a.params).forEach(function (k) { o[k] = a.params[k]; });
    return o;
  }
  // Segment rule referenced by an action: an existing segment id, or a tmpId created earlier in the same proposal.
  function ruleFor(world, p, segId) {
    if (!segId) return null;
    var s = world.segments && world.segments.byId[segId];
    if (s) return s.rule;
    var found = null;
    acts(p).forEach(function (a) {
      var x = pl(a);
      if (a.type === 'segment/create' && x.segment && (x.tmpId === segId || x.segment.tmpId === segId || segId === '$1')) found = found || x.segment.rule;
    });
    return found;
  }
  function bitsFor(world, rule) {
    if (!rule || !MC.segments || typeof MC.segments.evaluate !== 'function') return null;
    try { return MC.segments.evaluate(world, rule).bits; } catch (e) { return null; }
  }
  function reachOf(world, bits, ch) {
    var P = world.profiles, bit = MC.CH.BIT[ch], n = 0, r = 0;
    for (var i = 0; i < P.n; i++) if (bits[i]) { n++; if (can(P, i, bit)) r++; }
    return { n: n, reach: r, pct: n ? r / n : 0 };
  }
  function spentBefore(world, cid, ch, d) {
    var days = world.metrics.days, k = F().COST, s = 0, end = Math.min(days.length, d - MC.time.DAY0);
    for (var i = 0; i < end; i++) { var cd = days[i].c && days[i].c[cid], f = cd && cd.ch && cd.ch[ch]; if (f) s += f[k]; }
    return s;
  }
  function variantSends(world, cid, vid) {
    var days = world.metrics.days, s = 0;
    for (var i = 0; i < days.length; i++) { var cd = days[i].c && days[i].c[cid], f = cd && cd.v && cd.v[vid]; if (f) s += f[F().SENT]; }
    return s;
  }
  G._h = { campaignIds: campaignIds, ruleFor: ruleFor, reachOf: reachOf, spentBefore: spentBefore, variantSends: variantSends };

  /* ---------------- registry (§6.1) ---------------- */
  G.define('consent', { label: 'Consent respected', blocking: true, immutable: true,
    rule: 'No action targets a channel people haven’t opted into; new audiences need 50% reach on the primary channel.',
    fn: function (world, p) {
      var notes = [];
      for (var k = 0; k < acts(p).length; k++) {
        var a = acts(p)[k], x = pl(a), c = camp(world, campaignOfAction(world, a));
        var ch = a.type === 'variant/create' ? (x.variant && x.variant.channel) : x.channel;
        if (c && ch && ['campaign/setSendHour', 'campaign/setAlloc', 'campaign/setChannelPaused', 'variant/create'].indexOf(a.type) >= 0 && c.channels.indexOf(ch) < 0) {
          return { pass: false, detail: chName(ch) + ' isn’t one of ' + c.name + '’s channels.' };
        }
        var rule = null, primary = null;
        if (a.type === 'campaign/include' && x.on !== false && c) { rule = ruleFor(world, p, x.segmentId); primary = c.channels[0]; }
        else if (a.type === 'campaign/create' && x.campaign) {
          rule = x.segment ? x.segment.rule : ruleFor(world, p, x.campaign.segmentId);
          primary = (x.campaign.channels || [])[0];
        }
        if (rule && primary && world.profiles) {
          var bits = bitsFor(world, rule);
          if (bits) {
            var r = reachOf(world, bits, primary);
            if (r.n && r.pct < 0.5) return { pass: false, detail: 'Only ' + fmtPct(r.pct) + ' of ' + fmtN(r.n) + ' people can get ' + chName(primary).toLowerCase().replace('sms', 'SMS') + ' (needs 50%).' };
            notes.push(fmtPct(r.pct) + ' of ' + fmtN(r.n) + ' people can get ' + chName(primary).replace('Email', 'email').replace('Push', 'push') + '.');
          }
        }
      }
      return { pass: true, detail: notes[0] || 'Every action stays within people’s channel permissions.' };
    } });

  G.define('freqCap', { label: 'Frequency cap', blocking: true,
    rule: 'Projected sends stay within the 7-day cap; the simulation enforces it on every send too.',
    fn: function (world, p) {
      var cap = (world.guardrails && world.guardrails.freqCap) || { email: 4, sms: 2, push: 5 }, P = world.profiles;
      for (var k = 0; k < acts(p).length; k++) {
        var a = acts(p)[k], x = pl(a), c = camp(world, campaignOfAction(world, a));
        if (a.type !== 'campaign/include' || x.on === false || !c) continue;
        var bits = bitsFor(world, ruleFor(world, p, x.segmentId));
        if (!bits) continue;
        var owned = c.channels.filter(function (ch) { return MC.CH.OWNED.indexOf(ch) >= 0; });
        for (var j = 0; j < owned.length; j++) {
          var ci = MC.CH.IDX[owned[j]], n = 0, at = 0;
          for (var i = 0; i < P.n; i++) {
            if (!bits[i]) continue;
            n++;
            var s7 = 0, b = i * 21 + ci * 7;
            for (var q = 0; q < 7; q++) s7 += P.sent7[b + q];
            if (s7 >= (cap[owned[j]] || 99)) at++;
          }
          if (n && at / n > 0.5) return { pass: false, detail: fmtPct(at / n) + ' of the new audience already hit the ' + chName(owned[j]) + ' cap this week.' };
        }
      }
      return { pass: true, detail: 'Within the 7-day cap (email ' + cap.email + ', SMS ' + cap.sms + ', push ' + cap.push + '), which every send also respects.' };
    } });

  function quietFail(world, ch, hour) {
    var q = (world.guardrails && world.guardrails.quiet) || { start: 21, end: 8, channels: ['sms', 'push'] };
    if ((q.channels || []).indexOf(ch) < 0 || !isNum(hour)) return null;
    return MC.time.inQuiet(hour, q) ? chName(ch) + ' at ' + hh(hour) + ' falls in quiet hours (' + hh(q.start) + '–' + hh(q.end) + ').' : null;
  }
  G.define('quietHours', { label: 'Quiet hours', blocking: true, rule: 'SMS and push never send between 21:00 and 08:00 in the recipient’s own time zone.',
    fn: function (world, p) {
      for (var k = 0; k < acts(p).length; k++) {
        var a = acts(p)[k], x = pl(a), msg = null;
        if (a.type === 'campaign/setSendHour') msg = quietFail(world, x.channel, x.hour);
        if (a.type === 'campaign/create' && x.campaign && x.campaign.sendHour) {
          sortedKeys(x.campaign.sendHour).forEach(function (ch) { msg = msg || quietFail(world, ch, x.campaign.sendHour[ch]); });
        }
        if (msg) return { pass: false, detail: msg };
      }
      return { pass: true, detail: 'No SMS or push send lands in quiet hours.' };
    } });

  G.define('maxShift', { label: 'Max change per run', blocking: true, rule: 'Traffic or budget moved in one run stays within the limit.',
    fn: function (world, p) {
      var lim = ((world.guardrails && world.guardrails.maxShiftPct) || 20) / 100, worst = 0, what = '';
      acts(p).forEach(function (a) {
        var x = pl(a), c = camp(world, campaignOfAction(world, a)), moved = 0, w = '';
        if (a.type === 'campaign/setAlloc' && c) {
          var old = (c.alloc && c.alloc[x.channel]) || {}, nw = x.alloc || {}, keys = {};
          sortedKeys(old).concat(sortedKeys(nw)).forEach(function (k2) { keys[k2] = true; });
          sortedKeys(keys).forEach(function (k2) { moved += Math.abs((+nw[k2] || 0) - (+old[k2] || 0)); });
          moved /= 2; w = chName(x.channel).replace('Email', 'email') + ' traffic';
        } else if (a.type === 'campaign/setBudget' && c) {
          var ob = (c.budget && c.budget.byChannel) || {}, nb = x.byChannel || {}, ks = {};
          sortedKeys(ob).concat(sortedKeys(nb)).forEach(function (k3) { ks[k3] = true; });
          sortedKeys(ks).forEach(function (k3) { moved += Math.abs((+nb[k3] || 0) - (+ob[k3] || 0)); });
          moved = c.budget && c.budget.total > 0 ? moved / 2 / c.budget.total : 0; w = 'the budget';
        } else if (a.type === 'variant/create' && isNum(x.share)) { moved = x.share; w = 'traffic to the new variant'; }
        if (moved > worst) { worst = moved; what = w; }
      });
      if (worst > lim + 1e-9) return { pass: false, detail: 'Moves ' + fmtPct(worst) + ' of ' + what + ' (limit ' + fmtPct(lim) + ').' };
      return { pass: true, detail: worst > 0 ? 'Moves ' + fmtPct(worst) + ' of ' + what + ' (limit ' + fmtPct(lim) + ').' : 'Moves no traffic or budget.' };
    } });

  G.define('minSample', { label: 'Minimum sample', blocking: true, rule: 'Enough sends before pausing a variant; enough people before creating a segment.',
    fn: function (world, p, def) {
      var min = (world.guardrails && world.guardrails.minSample) || 500, prm = agentParams(world, p, def), detail = null;
      for (var k = 0; k < acts(p).length; k++) {
        var a = acts(p)[k], x = pl(a);
        if (a.type === 'variant/setStatus' && x.status !== 'live') {
          var v = variant(world, x.id);
          if (!v) continue;
          var s = variantSends(world, v.campaignId, v.id);
          if (s < min) return { pass: false, detail: 'Variant ' + v.name + ' has ' + fmtN(s) + ' sends; pausing needs ' + fmtN(min) + '.' };
          detail = 'Variant ' + v.name + ' has ' + fmtN(s) + ' sends (minimum ' + fmtN(min) + ').';
        }
        if (a.type === 'segment/create' && x.segment) {
          var need = isNum(prm.minSupport) ? prm.minSupport : 150, bits = bitsFor(world, x.segment.rule), n = 0;
          if (bits) for (var i = 0; i < bits.length; i++) n += bits[i];
          if (n < need) return { pass: false, detail: 'The new segment has ' + fmtN(n) + ' people; it needs at least ' + fmtN(need) + '.' };
          detail = detail || 'The new segment has ' + fmtN(n) + ' people (minimum ' + fmtN(need) + ').';
        }
      }
      return { pass: true, detail: detail || 'Nothing here needs a minimum sample.' };
    } });

  G.define('keepOneLive', { label: 'Keeps a variant live', blocking: true, rule: 'Never pauses the last live variant on a channel.',
    fn: function (world, p) {
      var leaving = {};
      acts(p).forEach(function (a) { if (a.type === 'variant/setStatus' && pl(a).status !== 'live') leaving[pl(a).id] = true; });
      var ids = sortedKeys(leaving);
      for (var k = 0; k < ids.length; k++) {
        var v = variant(world, ids[k]);
        if (!v) continue;
        var others = MC.catalog.variantsOf(world, v.campaignId, v.channel).filter(function (o) { return o.status === 'live' && !leaving[o.id]; });
        if (!others.length) return { pass: false, detail: 'Variant ' + v.name + ' is the last live ' + chName(v.channel).replace('Email', 'email') + ' variant.' };
      }
      return { pass: true, detail: ids.length ? 'Other variants stay live on the channel.' : 'No variant is paused.' };
    } });

  G.define('budgetCap', { label: 'Within budget', blocking: true, rule: 'Campaign total unchanged; planned daily spend stays under the daily cap.',
    fn: function (world, p) {
      var cap = (world.guardrails && world.guardrails.maxDailySpend) || 2500, d = today(world), detail = null;
      for (var k = 0; k < acts(p).length; k++) {
        var a = acts(p)[k], x = pl(a), c = camp(world, campaignOfAction(world, a));
        if (a.type === 'campaign/setBudget' && c) {
          // Partial updates merge over the current budget, exactly as the campaign/setBudget reducer does.
          var nb = Object.assign({}, (c.budget && c.budget.byChannel) || {}, x.byChannel || {}), tot = 0, daily = 0;
          var daysLeft = Math.max(1, MC.time.dayOf(c.endTick - 1) - Math.max(d, MC.time.dayOf(c.startTick)) + 1);
          sortedKeys(nb).forEach(function (ch) {
            tot += +nb[ch] || 0;
            daily += Math.max(0, (+nb[ch] || 0) - spentBefore(world, c.id, ch, d)) / daysLeft;
          });
          var was = (c.budget && c.budget.total) || 0;
          if (Math.abs(tot - was) > 0.5) return { pass: false, detail: 'Changes the total from ' + fmtMoney(was) + ' to ' + fmtMoney(tot) + '.' };
          if (daily > cap + 0.5) return { pass: false, detail: 'Plans ' + fmtMoney(daily) + ' a day (cap ' + fmtMoney(cap) + ').' };
          detail = 'Total stays ' + fmtMoney(was) + '; about ' + fmtMoney(daily) + ' a day (cap ' + fmtMoney(cap) + ').';
        }
        if (a.type === 'campaign/setEnd' && c) detail = detail || 'Total stays ' + fmtMoney((c.budget && c.budget.total) || 0) + '; a longer run lowers daily spend.';
        if (a.type === 'campaign/create' && x.campaign) {
          var cc = x.campaign, t2 = 0, days = Math.max(1, (cc.endTick - cc.startTick) / 24);
          sortedKeys((cc.budget && cc.budget.byChannel) || {}).forEach(function (ch) { t2 += +cc.budget.byChannel[ch] || 0; });
          if (t2 / days > cap + 0.5) return { pass: false, detail: 'Plans ' + fmtMoney(t2 / days) + ' a day (cap ' + fmtMoney(cap) + ').' };
          detail = 'About ' + fmtMoney(t2 / days) + ' a day (cap ' + fmtMoney(cap) + ').';
        }
      }
      return { pass: true, detail: detail || 'No budget change.' };
    } });

  G.define('protectDrafts', { label: 'Doesn’t touch drafts', blocking: true, immutable: true, rule: 'Agents never change a campaign that is still a draft.',
    fn: function (world, p) {
      var ids = campaignIds(world, p);
      for (var k = 0; k < ids.length; k++) {
        var c = camp(world, ids[k]);
        if (c && c.status === 'draft') return { pass: false, detail: c.name + ' is still a draft.' };
      }
      return { pass: true, detail: ids.length ? 'The campaign isn’t a draft.' : 'No existing campaign is changed.' };
    } });

  G.define('brand', { label: 'Brand & compliance', blocking: true, rule: 'New copy passes every brand and compliance check.',
    fn: function (world, p) {
      var brand = world.guardrails && world.guardrails.brand, list = [];
      acts(p).forEach(function (a) {
        var x = pl(a);
        if (a.type === 'variant/create' && x.variant) list.push(x.variant);
        if ((a.type === 'campaign/create' || a.type === 'campaign/applyPlan') && Array.isArray(x.variants)) x.variants.forEach(function (v) { list.push(v); });
      });
      if (!list.length || !MC.copy || typeof MC.copy.check !== 'function') return { pass: true, detail: 'No new copy.' };
      for (var k = 0; k < list.length; k++) {
        var fails = MC.copy.check(list[k], brand).filter(function (r) { return r.status === 'fail'; });
        if (fails.length) return { pass: false, detail: (list[k].name ? 'Variant ' + list[k].name + ': ' : '') + fails[0].label + '. ' + fails[0].detail };
      }
      return { pass: true, detail: list.length === 1 ? 'The new copy passes every check.' : 'All ' + list.length + ' variants pass every check.' };
    } });

  G.define('targetFresh', { label: 'Unchanged since proposed', blocking: true, rule: 'What the proposal changes is still the version it looked at.',
    fn: function (world, p) {
      var bv = p.baseVer || {}, ids = sortedKeys(bv);
      for (var k = 0; k < ids.length; k++) {
        var id = ids[k], e = (world.campaigns && world.campaigns.byId[id]) || (world.variants && world.variants.byId[id]) || (world.segments && world.segments.byId[id]);
        if (!e) return { pass: false, detail: id + ' no longer exists.' };
        if ((e.ver || 0) !== bv[id]) return { pass: false, detail: (e.name ? (e.campaignId ? 'Variant ' + e.name : e.name) : id) + ' changed since this was proposed.' };
      }
      return { pass: true, detail: ids.length ? 'Nothing changed since it was proposed.' : 'Nothing to compare.' };
    } });

  G.define('maxSuppress', { label: 'Suppression ≤ 15% of audience', blocking: true, rule: 'Resting people never removes more than the limit of a campaign’s treatment audience.',
    fn: function (world, p, def) {
      var prm = agentParams(world, p, def), lim = (isNum(prm.maxSuppressPct) ? prm.maxSuppressPct : 15) / 100, t = world.meta.tick, P = world.profiles, worst = null;
      for (var k = 0; k < acts(p).length; k++) {
        var a = acts(p)[k], x = pl(a);
        if (a.type !== 'profiles/suppress') continue;
        var E = world.enroll && world.enroll[x.campaignId], ci = MC.CH.IDX[x.channel];
        if (!E || !(ci >= 0 && ci < 3)) continue;
        var prop = {}, n = 0, sup = 0;
        (x.idx || []).forEach(function (i) { prop[i] = true; });
        for (var i = 0; i < P.n; i++) {
          if (E.step[i] === -1 || E.ctl[i]) continue;
          n++;
          if (P.supUntil[i * 3 + ci] > t || prop[i]) sup++;
        }
        var share = n ? sup / n : 0;
        if (!worst || share > worst.share) worst = { share: share, n: n, sup: sup, ch: x.channel };
      }
      if (!worst) return { pass: true, detail: 'Nobody is suppressed.' };
      var txt = fmtN(worst.sup) + ' of ' + fmtN(worst.n) + ' people (' + fmtPct(worst.share) + ') rested on ' + chName(worst.ch) + ', limit ' + fmtPct(lim) + '.';
      return { pass: worst.share <= lim + 1e-9, detail: txt };
    } });

  function hasCtlKey(o, depth) {
    if (!o || typeof o !== 'object' || depth > 6) return false;
    if (ArrayBuffer.isView(o)) return false;
    var ks = Object.keys(o);
    for (var i = 0; i < ks.length; i++) {
      if (ks[i] === 'ctl' || ks[i] === 'ctlStatus') return true;
      if (hasCtlKey(o[ks[i]], depth + 1)) return true;
    }
    return false;
  }
  G.define('holdout', { label: 'Control group untouched', blocking: true, rule: 'Actions never change what the control group gets.',
    fn: function (world, p) {
      for (var k = 0; k < acts(p).length; k++) {
        var a = acts(p)[k], x = pl(a);
        if (hasCtlKey(x, 0)) return { pass: false, detail: 'This action edits the control group’s plan directly.' };
        if (a.type === 'profiles/suppress' && x.campaignId) {
          var E = world.enroll && world.enroll[x.campaignId], hit = 0;
          if (E) (x.idx || []).forEach(function (i) { if (E.ctl[i]) hit++; });
          if (hit) return { pass: false, detail: fmtN(hit) + ' of the people to rest are in the control group.' };
        }
      }
      return { pass: true, detail: 'The control group keeps the original plan.' };
    } });

  G.DEFAULTS = G.list();

  /* ---------------- campaign preflight (§10.3) ---------------- */
  // Audience bits of a campaign-like object: segmentId (or opts.segment) ∪ include − suppress.
  function audienceOf(world, c, opts) {
    var n = world.profiles.n, out = new Uint8Array(n), any = false, i;
    function addRule(rule, on) {
      var b = bitsFor(world, rule);
      if (!b) return;
      for (i = 0; i < n; i++) if (b[i]) out[i] = on ? 1 : 0;
      if (on) any = true;
    }
    var seg = c.segmentId && world.segments.byId[c.segmentId];
    if (seg) addRule(seg.rule, true);
    else if (opts && opts.segment && opts.segment.rule) addRule(opts.segment.rule, true);
    (c.include || []).forEach(function (id) { var s = world.segments.byId[id]; if (s) addRule(s.rule, true); });
    (c.suppress || []).forEach(function (id) { var s = world.segments.byId[id]; if (s) addRule(s.rule, false); });
    return any ? out : null;
  }
  function variantsFor(world, c, opts) {
    if (opts && Array.isArray(opts.variants)) return opts.variants;
    if (Array.isArray(c.variants)) return c.variants;
    if (!c.id || !world.variants) return [];
    return MC.catalog.variantsOf(world, c.id).filter(function (v) { return v.status === 'live' || v.status === 'draft'; });
  }
  function overlapsInTime(a, b) { return a.startTick < b.endTick && b.startTick < a.endTick; }

  // preflight(world, campaignLike, opts?) -> [{id, label, status:'pass'|'warn'|'fail', detail}]
  //   opts = { variants?: VariantDraft[], segment?: {name, rule} } for planner drafts that aren't in the world yet.
  G.preflight = function (world, campaignLike, opts) {
    var c = campaignLike || {}, out = [], g = world.guardrails || {};
    var channels = Array.isArray(c.channels) ? c.channels : [];
    function item(id, label, status, detail) { out.push({ id: id, label: label, status: status, detail: detail }); }

    // 1. audience
    var seg = c.segmentId && world.segments.byId[c.segmentId], segName = seg ? seg.name : (opts && opts.segment && opts.segment.name) || null;
    var bits = audienceOf(world, c, opts), size = 0, i;
    if (bits) for (i = 0; i < bits.length; i++) size += bits[i];
    if (!bits) item('segment', 'Audience', 'fail', 'Pick an audience segment.');
    else if (!size) item('segment', 'Audience', 'fail', (segName || 'The audience') + ' has nobody in it right now.');
    else item('segment', 'Audience', 'pass', (segName || 'Audience') + ' · ' + fmtN(size) + ' people.');

    // 2. consent coverage on the primary channel
    var primary = channels[0];
    if (!primary) item('consent', 'Consent coverage', 'fail', 'Pick at least one channel.');
    else if (bits && size) {
      var r = reachOf(world, bits, primary);
      var nm = primary === 'sms' ? 'SMS' : chName(primary).toLowerCase();
      item('consent', 'Consent coverage', r.pct >= 0.5 ? 'pass' : 'fail', fmtPct(r.pct) + ' of the audience can get ' + nm + (r.pct >= 0.5 ? '.' : ' (needs 50%).'));
    } else item('consent', 'Consent coverage', 'fail', 'No audience to check yet.');

    // 3. content for every channel
    var vs = variantsFor(world, c, opts), missing = [], paidMissing = [];
    channels.forEach(function (ch) {
      var has = vs.some(function (v) { return v.channel === ch && v.status !== 'retired' && v.status !== 'paused'; });
      if (has) return;
      if (MC.CH.OWNED.indexOf(ch) >= 0) missing.push(chName(ch)); else paidMissing.push(chName(ch));
    });
    if (missing.length) item('content', 'Content', 'fail', 'Add at least one variant for ' + missing.join(', ') + '.');
    else if (paidMissing.length) item('content', 'Content', 'warn', paidMissing.join(', ') + ' will run with generic creative until you add a variant.');
    else item('content', 'Content', channels.length ? 'pass' : 'fail', channels.length ? 'Every channel has content.' : 'Pick at least one channel.');

    // 4. brand & compliance
    var worstB = null;
    if (MC.copy && typeof MC.copy.check === 'function') {
      vs.forEach(function (v) {
        if (channels.indexOf(v.channel) < 0) return;
        MC.copy.check(v, g.brand).forEach(function (x) {
          if (x.status === 'pass') return;
          if (!worstB || (x.status === 'fail' && worstB.x.status !== 'fail')) worstB = { v: v, x: x };
        });
      });
    }
    if (worstB) item('brand', 'Brand & compliance', worstB.x.status, chName(worstB.v.channel) + ' ' + (worstB.v.name || '') + ': ' + worstB.x.label + '. ' + worstB.x.detail);
    else item('brand', 'Brand & compliance', 'pass', vs.length ? 'All copy passes the brand checks.' : 'No copy to check yet.');

    // 5. quiet hours
    var qmsg = null;
    sortedKeys(c.sendHour || {}).forEach(function (ch) { if (channels.indexOf(ch) >= 0) qmsg = qmsg || quietFail(world, ch, c.sendHour[ch]); });
    item('quiet', 'Quiet hours', qmsg ? 'fail' : 'pass', qmsg || 'No SMS or push send is scheduled in quiet hours.');

    // 6. budget
    var by = (c.budget && c.budget.byChannel) || {}, total = 0, zero = [];
    channels.forEach(function (ch) { var b = +by[ch] || 0; total += b; if (!(b > 0)) zero.push(chName(ch)); });
    var days = Math.max(1, ((c.endTick || 0) - (c.startTick || 0)) / 24), daily = total / days, cap = g.maxDailySpend || 2500;
    if (!(total > 0)) item('budget', 'Budget', 'fail', 'Set a budget above $0.');
    else if (daily > cap + 0.5) item('budget', 'Budget', 'fail', fmtMoney(daily) + ' a day is over the ' + fmtMoney(cap) + ' daily cap.');
    else if (zero.length) item('budget', 'Budget', 'warn', zero.join(', ') + (zero.length > 1 ? ' have' : ' has') + ' no budget, so ' + (zero.length > 1 ? 'they' : 'it') + ' won’t send.');
    else item('budget', 'Budget', 'pass', fmtMoney(total) + ' total, about ' + fmtMoney(daily) + ' a day (daily cap ' + fmtMoney(cap) + ').');

    // 7. frequency-cap collisions with live and scheduled campaigns (warn only)
    var clash = null;
    if (bits && size && isNum(c.startTick) && isNum(c.endTick)) {
      (world.campaigns.order || []).forEach(function (cid) {
        var o = world.campaigns.byId[cid];
        if (!o || o.id === c.id || (o.status !== 'live' && o.status !== 'scheduled') || !overlapsInTime(o, c)) return;
        var shared = o.channels.filter(function (ch) { return MC.CH.OWNED.indexOf(ch) >= 0 && channels.indexOf(ch) >= 0; });
        if (!shared.length) return;
        var ob = audienceOf(world, o, null);
        if (!ob) return;
        var both = 0;
        for (var j = 0; j < ob.length; j++) if (ob[j] && bits[j]) both++;
        if (both && (!clash || both > clash.n)) clash = { n: both, name: o.name, ch: shared[0] };
      });
    }
    if (clash) item('freqCap', 'Frequency cap', 'warn', fmtN(clash.n) + ' people are also in ' + clash.name + ' on ' + (clash.ch === 'sms' ? 'SMS' : clash.ch) + '; the daily and 7-day caps will hold back some sends.');
    else item('freqCap', 'Frequency cap', 'pass', 'No overlap with other running campaigns on the same channels.');

    // 8. start time
    var now = world.meta.tick;
    if (!isNum(c.startTick) || !isNum(c.endTick) || c.endTick <= c.startTick) item('start', 'Dates', 'fail', 'The end must come after the start.');
    else if (c.startTick < now + 1) item('start', 'Dates', 'fail', 'The start time has passed. Pick a time after ' + (MC.fmt && MC.fmt.stamp ? MC.fmt.stamp(now) : 'now') + '.');
    else item('start', 'Dates', 'pass', 'Starts ' + (MC.fmt && MC.fmt.stamp ? MC.fmt.stamp(c.startTick) : 'later') + ', runs ' + Math.round(days) + (Math.round(days) === 1 ? ' day.' : ' days.'));

    // 9. Phase 7 N5: the journey publish guard (missing unsubscribe, an empty branch, no way out, an empty audience, overlap with a live program)
    if (c.journey && c.journey.steps && MC.journey && MC.journey.guard && MC.programs && MC.programs.guardContext) {
      var gf = MC.journey.guard(c.journey.steps, MC.programs.guardContext(world, c)), gb = gf.filter(function (f) { return f.severity === 'block'; }), gw = gf.filter(function (f) { return f.severity === 'warn'; });
      if (gb.length) item('journey', 'Journey', 'fail', gb[0].text + (gb.length > 1 ? ' (and ' + (gb.length - 1) + ' more)' : ''));
      else if (gw.length) item('journey', 'Journey', 'warn', gw[0].text + (gw.length > 1 ? ' (and ' + (gw.length - 1) + ' more)' : ''));
      else item('journey', 'Journey', 'pass', 'No missing unsubscribe, empty branch or dead end.');
    }
    return out;
  };

  /* ======================= autonomy policy and Stop everything (Phase 1, lane B) =======================
     ONE source of truth for "what may agents do without asking". world.policy = { workspace: {key: value}, goals: {goalId: {key: value}} };
     a missing key falls back goal -> workspace -> POLICY_DEFAULTS. world.freeze = { on, since, reason, by, last } is Stop everything.
     Mapping with the per-agent control: an agent's Off / Suggest / Autopilot is its CEILING; the policy is the filter inside it.
       Off      the agent does not run.
       Suggest  every change queues for you, whatever the policy says.
       Autopilot a change applies by itself only when its risk is within the agent's limit AND every kind of thing it touches is
                 allowed here (send, new copy, audiences, budgets, spend per day); otherwise it queues with the reason.
     While frozen nothing sends and nothing an agent decided applies; proposals still queue and are marked held. Pure functions of the world. */
  G.POLICY_KEYS = [
    { key: 'send', label: 'Send approved messages', kind: 'bool', plain: 'Send messages you have already approved', cls: 'Send' },
    { key: 'copy', label: 'Publish new copy', kind: 'bool', plain: 'Publish new copy', cls: 'New copy' },
    { key: 'audiences', label: 'Create or change audiences', kind: 'bool', plain: 'Create or change audiences', cls: 'New audience' },
    { key: 'budgets', label: 'Change budgets', kind: 'bool', plain: 'Change budgets', cls: 'Budget change' },
    { key: 'spend', label: 'Spend per day', kind: 'money', plain: 'Spend new money, up to a daily amount', cls: 'Spend' }
  ];
  /* Phase 7 lane N3: the autonomy dial. Each key above is an action class with four levels. The Phase 1 toggles are the SAME state:
     a stored true / a spend above $0 reads as "tell" and a stored false / $0 as "suggest", so nothing saved before is lost. A level that
     is chosen explicitly lives beside the old value as <key>Level ('off' and 'quiet' have no old equivalent) and is kept consistent with
     it by policy/set and autonomy/set. LEVEL_RANK orders them: a proposal that touches several classes runs at the lowest.
       off      the agent never does this, and no suggestion is made
       suggest  the agent suggests and waits for you (the Phase 1 "ask first")
       tell     it runs, then shows up in "Done by agents" with Undo and the time Undo ends
       quiet    it runs and is only in the audit log (no toast) */
  G.LEVELS = [
    { id: 'off', label: 'Off', plain: 'Agents don’t do this' },
    { id: 'suggest', label: 'Suggest', plain: 'Agents suggest it and wait for you' },
    { id: 'tell', label: 'Do and tell me', plain: 'Agents do it, then show it to you with Undo' },
    { id: 'quiet', label: 'Do quietly', plain: 'Agents do it; you see it in the audit log' }
  ];
  G.LEVEL_RANK = { off: 0, suggest: 1, tell: 2, quiet: 3 };
  G.levelDoes = function (level) { return G.LEVEL_RANK[level] >= 2; };
  // Recommended: approved sends go out; anything new (copy, audiences, budgets, money) asks first.
  G.POLICY_DEFAULTS = { send: true, copy: false, audiences: false, budgets: false, spend: 0 };
  G.policyKey = function (key) { for (var i = 0; i < G.POLICY_KEYS.length; i++) if (G.POLICY_KEYS[i].key === key) return G.POLICY_KEYS[i]; return null; };

  // Effective policy for a goal (mission id) or the workspace (goalId falsy): values plus where each came from.
  G.policy = function (world, goalId) {
    var P = (world && world.policy) || {}, ws = P.workspace || {}, go = (goalId && P.goals && P.goals[goalId]) || {};
    var out = { source: {}, level: {} };
    function lvlIn(layer, k) {
      var lv = layer[k.key + 'Level'];
      if (G.LEVEL_RANK[lv] !== undefined) return lv;
      if (layer[k.key] === undefined) return undefined;
      return (k.kind === 'money' ? layer[k.key] > 0 : !!layer[k.key]) ? 'tell' : 'suggest';
    }
    G.POLICY_KEYS.forEach(function (k) {
      var key = k.key, lv;
      if (go[key] !== undefined || lvlIn(go, k)) { out.source[key] = 'goal'; lv = lvlIn(go, k); out[key] = go[key] !== undefined ? go[key] : (k.kind === 'money' ? ws[key] !== undefined ? ws[key] : G.POLICY_DEFAULTS[key] : G.levelDoes(lv)); }
      else if (ws[key] !== undefined || lvlIn(ws, k)) { out.source[key] = 'workspace'; lv = lvlIn(ws, k); out[key] = ws[key] !== undefined ? ws[key] : (k.kind === 'money' ? G.POLICY_DEFAULTS[key] : G.levelDoes(lv)); }
      else { out[key] = G.POLICY_DEFAULTS[key]; out.source[key] = 'default'; lv = lvlIn(G.POLICY_DEFAULTS, k); }
      out.level[key] = lv;
    });
    return out;
  };
  // One plain line per setting: "Send approved messages: yes".
  G.policyLines = function (eff) {
    return G.POLICY_KEYS.map(function (k) {
      var v = eff[k.key], on = eff.level ? G.levelDoes(eff.level[k.key]) && (k.kind !== 'money' || v > 0) : (k.kind === 'money' ? v > 0 : !!v);
      return { key: k.key, label: k.label, on: on, value: v,
        text: k.kind === 'money' ? (v > 0 ? 'Spend up to ' + fmtMoney(v) + ' a day' : 'Ask before spending') : (on ? k.label : 'Ask before: ' + k.label.charAt(0).toLowerCase() + k.label.slice(1)) };
    });
  };
  G.goalOfCampaign = function (world, cid) {
    var s = world.missions;
    if (!s || !cid) return null;
    for (var i = 0; i < s.order.length; i++) {
      var m = s.byId[s.order[i]], arts = (m && m.artifacts) || [];
      for (var j = 0; j < arts.length; j++) if (arts[j].kind === 'campaign' && arts[j].id === cid) return m.id;
    }
    return null;
  };

  // What a proposal touches, as policy keys, and the daily spend it commits.
  var ACTION_KEYS = {
    'campaign/create': ['send', 'copy'], 'campaign/setStatus': [], 'variant/setStatus': [], 'campaign/setChannelPaused': [],
    'variant/create': ['copy'], 'variant/update': ['copy'], 'block/create': ['copy'], 'block/update': ['copy'],
    'message/create': ['copy'], 'message/update': ['copy'], 'message/publish': ['copy'],
    'segment/create': ['audiences'], 'segment/update': ['audiences'], 'segment/remove': ['audiences'], 'campaign/setSegment': ['audiences'],
    'campaign/setBudget': ['budgets'], 'campaign/setEnd': ['budgets']
  };
  function sumObj(o) { var s = 0; sortedKeys(o).forEach(function (k) { if (isNum(o[k]) && o[k] > 0) s += o[k]; }); return s; }
  function dailySpendOf(world, a) {
    var x = pl(a), t = a.type, c = camp(world, x.id), now = world.meta.tick;
    if (t === 'campaign/create' && x.campaign && x.campaign.budget) {
      var cc = x.campaign, tot = sumObj(cc.budget.byChannel), days = isNum(cc.startTick) && isNum(cc.endTick) ? Math.max(1, (cc.endTick - cc.startTick) / 24) : 7;
      return tot / days;
    }
    if (t === 'campaign/setBudget' && c && isObj(x.byChannel)) {
      var by = {}; sortedKeys(c.budget.byChannel).forEach(function (k) { by[k] = c.budget.byChannel[k]; });
      sortedKeys(x.byChannel).forEach(function (k) { by[k] = x.byChannel[k]; });
      return Math.max(0, sumObj(by) - c.budget.total) / Math.max(1, ((c.endTick || now) - now) / 24);
    }
    if (t === 'campaign/setEnd' && c && isNum(x.endTick) && x.endTick > c.endTick) return c.budget.total / Math.max(1, (c.endTick - c.startTick) / 24);
    return 0;
  }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function startsLive(a) {
    var x = pl(a);
    if (a.type === 'campaign/setStatus' || a.type === 'variant/setStatus') return x.status === 'live' || x.status === 'scheduled';
    if (a.type === 'campaign/setChannelPaused') return x.paused === false;
    return false;
  }
  G.policyNeeds = function (world, p) {
    var keys = [], spend = 0;
    acts(p).forEach(function (a) {
      var ks = (ACTION_KEYS[a.type] || []).slice();
      if (startsLive(a)) ks.push('send');
      ks.forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); });
      spend += dailySpendOf(world, a);
    });
    if (spend > 0) keys.push('spend');
    return { keys: keys, spend: Math.round(spend) };
  };
  // null when the policy lets this proposal apply on its own, else { key, level, goal, text } naming the first thing that must ask
  // (level 'suggest') or that agents may not do at all (level 'off': the run drops it instead of queueing it).
  G.policyGate = function (world, p) {
    var ids = campaignIds(world, p), goal = null;
    for (var i = 0; i < ids.length && !goal; i++) goal = G.goalOfCampaign(world, ids[i]);
    var eff = G.policy(world, goal), need = G.policyNeeds(world, p), ask = null;
    for (var k = 0; k < need.keys.length; k++) {
      var key = need.keys[k], def = G.policyKey(key), lv = eff.level[key];
      var low = def.label.charAt(0).toLowerCase() + def.label.slice(1);
      if (lv === 'off') return { key: key, level: 'off', goal: goal, text: 'agents may not ' + low + ' (it is set to Off)' };
      if (ask) continue;
      if (key === 'spend') { if (!G.levelDoes(lv) || need.spend > eff.spend) ask = { key: key, level: 'suggest', goal: goal, text: !G.levelDoes(lv) ? 'you asked to approve: ' + low : 'this adds about ' + fmtMoney(need.spend) + ' a day and your limit is ' + fmtMoney(eff.spend) }; }
      else if (!G.levelDoes(lv)) ask = { key: key, level: 'suggest', goal: goal, text: 'you asked to approve: ' + low };
    }
    return ask;
  };
  // The level a proposal that passed the gate runs at: the lowest level among the classes it touches ('tell' when it touches none).
  G.policyRunLevel = function (world, p) {
    var ids = campaignIds(world, p), goal = null;
    for (var i = 0; i < ids.length && !goal; i++) goal = G.goalOfCampaign(world, ids[i]);
    var eff = G.policy(world, goal), need = G.policyNeeds(world, p), lv = 'quiet';
    need.keys.forEach(function (key) { if (G.LEVEL_RANK[eff.level[key]] < G.LEVEL_RANK[lv]) lv = eff.level[key]; });
    if (!need.keys.length) lv = eff.level.send === 'quiet' ? 'quiet' : 'tell';   // tuning that touches no class (pauses, traffic splits) follows how quietly sends run
    return { level: lv, classes: need.keys.slice(), goal: goal };
  };

  // Stop everything. frozen(world) gates sim sends, the mission pulse and agent auto-apply.
  G.frozen = function (world) { return !!(world && world.freeze && world.freeze.on); };
  // Mission steps that cannot move while stopped: working, or queued with every dependency done.
  function heldSteps(world) {
    var s = world.missions, n = 0;
    if (!s) return 0;
    s.order.forEach(function (id) {
      var m = s.byId[id];
      if (!m || m.status === 'stopped' || m.status === 'done' || m.status === 'paused' || world.meta.tick < m.createdTick) return;
      if (m.status === 'planning') { n++; return; }
      var snap = {};
      (m.plan || []).forEach(function (st) { snap[st.id] = st.status; });
      (m.plan || []).forEach(function (st) {
        if (st.status === 'working') n++;
        else if (st.status === 'queued' && (st.needs || []).every(function (d) { return snap[d] === undefined || snap[d] === 'done' || snap[d] === 'skipped'; })) n++;
      });
    });
    return n;
  }
  G.heldProposals = function (world) {
    var P = world.proposals, out = [];
    ((P && P.open) || []).forEach(function (id) { var p = P.byId[id]; if (p && p.status === 'pending' && p.held) out.push(id); });
    return out;
  };
  // What is held right now: live campaigns whose sends are not going out, mission steps that cannot move, held suggestions.
  G.freezeSummary = function (world) {
    var f = (world && world.freeze) || {}, sends = 0;
    (world.campaigns.order || []).forEach(function (cid) { var c = camp(world, cid); if (c && c.status === 'live') sends++; });
    var held = G.heldProposals(world), steps = heldSteps(world) + held.length;
    return { on: !!f.on, since: f.since === undefined ? null : f.since, reason: f.reason || '', by: f.by || null, sends: sends, steps: steps, proposals: held.length, last: f.last || null };
  };
  /* ================= Phase 3 (lane L3): daily caps and recipient-time-zone quiet hours =================
     world.guardrails.caps = { marketing, lifecycle, tz } (all optional; see G.CAPS_DEFAULTS: no daily cap and workspace-zone quiet hours unless set, so the sample workspace is unchanged;
     a connected workspace starts with G.CAPS_RECOMMENDED). A message is exempt when its campaign
     is transactional; a campaign may override with c.cap = { perDay: n } or { exempt: true }. Counts are delivered touches today
     (owned-channel entries in the per-profile touch ring), so the send path and the guard agent read one source. Pure functions of the world. */
  G.CAPS_DEFAULTS = { marketing: 0, lifecycle: 0, tz: 'workspace', rules: [] };   // rules: Phase 7 N5 (see the block at the end of this file)
  G.CAPS_RECOMMENDED = { marketing: 1, lifecycle: 2, tz: 'recipient' };
  G.caps = function (world) {
    var c = (world && world.guardrails && world.guardrails.caps) || {}, d = G.CAPS_DEFAULTS;
    return { marketing: isNum(c.marketing) ? c.marketing : d.marketing, lifecycle: isNum(c.lifecycle) ? c.lifecycle : d.lifecycle,
      tz: c.tz === 'recipient' ? 'recipient' : 'workspace', rules: G.capRules(world) };
  };
  // 'transactional' | 'lifecycle' | 'marketing'
  G.messageClass = function (c) {
    if (!c) return 'marketing';
    if (c.transactional || c.kind === 'transactional' || (c.cap && c.cap.transactional)) return 'transactional';   // cap.transactional: set by campaign/setCap (Phase 7 N5), a logged, explicit choice
    return (c.program || c.kind === 'lifecycle') ? 'lifecycle' : 'marketing';
  };
  // Daily limit that applies to campaign c (0 = unlimited / exempt).
  G.capLimit = function (world, c) {
    var cls = G.messageClass(c);
    if (cls === 'transactional') return 0;
    if (c && c.cap) { if (c.cap.exempt) return 0; if (isNum(c.cap.perDay)) return c.cap.perDay; }
    return G.caps(world)[cls];
  };
  // Context built once per campaign per tick: { limit, cls, clsOf[allIdx] }.
  G.capContext = function (world, c) {
    var all = world.campaigns.all || world.campaigns.order, clsOf = new Array(all.length);
    for (var k = 0; k < all.length; k++) clsOf[k] = G.messageClass(camp(world, all[k]));
    var cls = G.messageClass(c), rl = G.capRules(world);
    // N5: rolling-window rules by channel and message type. Transactional messages bypass them, explicitly: `bypass` lists the rules that
    // would have held this message back, so the send path can count (log) every time the bypass was used.
    /* P7B-W3: a program's own frequency rule counts only the messages this program sent (camp = its index in the touch ring) */
    var pf = c && c.program && c.program.freq, own = [];
    if (pf && pf.max >= 1 && cls !== 'transactional') own.push({ id: 'program', channel: 'any', type: 'any', max: pf.max, days: pf.days, hours: pf.days * 24, chIdx: -1, camp: all.indexOf(c.id) });
    return { limit: G.capLimit(world, c), cls: cls, clsOf: clsOf, rules: cls === 'transactional' ? [] : G.rulesFor(rl, cls).concat(own), bypass: cls === 'transactional' ? rl.filter(function (r) { return r.type === 'any'; }) : [] };
  };
  // Messages of the same class delivered to profile i on day d (touch ring, newest 8).
  G.sentToday = function (ctx, P, i, d) {
    var n = 0, lo = d * 24, hi = lo + 24;
    for (var j = 0; j < 8; j++) {
      var k = i * 8 + j, c = P.touchC[k];
      if (c < 0 || P.touchCh[k] > 2 || P.touchT[k] < lo || P.touchT[k] >= hi) continue;   // owned channels only (ads aren't messages)
      if (ctx.clsOf[c] === ctx.cls) n++;
    }
    return n;
  };
  G.capHit = function (ctx, P, i, d) { return ctx.limit > 0 && G.sentToday(ctx, P, i, d) >= ctx.limit; };

  // Time zones: whole-hour offsets from UTC by state (standard time), relative to the workspace zone.
  var STATE_UTC = { WA: -8, OR: -8, CA: -8, NV: -8, ID: -7, UT: -7, CO: -7, MT: -7, WY: -7, NM: -7, AZ: -7, AK: -9, HI: -10,
    IL: -6, MN: -6, WI: -6, TX: -6, TN: -6, IA: -6, MO: -6, KS: -6, NE: -6, OK: -6, LA: -6, AR: -6, MS: -6, AL: -6, ND: -6, SD: -6,
    MI: -5, OH: -5, GA: -5, NC: -5, FL: -5, NY: -5, MA: -5, VT: -5, PA: -5, ME: -5, NH: -5, CT: -5, RI: -5, NJ: -5, VA: -5, WV: -5,
    SC: -5, IN: -5, KY: -5, DC: -5, MD: -5, DE: -5 };
  G.STATE_UTC = STATE_UTC;
  G.workspaceUtc = function (world) {
    var m = world && world.meta, q = world && world.guardrails && world.guardrails.quiet;
    if (m && isNum(m.tzOffset)) return m.tzOffset;
    if (q && isNum(q.wsUtc)) return q.wsUtc;
    return -8;   // the sample workspace runs on Pacific Time
  };
  // Int8Array per profile: hours to add to a workspace hour to get that person's local hour (0 = unknown or workspace mode).
  G.tzOffsets = function (world) {
    var P = world.profiles, n = P.n, key = n + '|' + G.caps(world).tz + '|' + G.workspaceUtc(world);
    var cache = world._tzOff;
    if (cache && cache.key === key && cache.P === P) return cache.arr;
    var arr = new Int8Array(n);
    if (G.caps(world).tz === 'recipient') {
      var ws = G.workspaceUtc(world), states = (MC.data && MC.data.STATES) || [], tbl = states.map(function (s) {
        var id = typeof s === 'string' ? s : (s && (s.id || s.code)), u = STATE_UTC[id];
        return u === undefined ? 0 : u - ws;
      });
      for (var i = 0; i < n; i++) arr[i] = P.state && P.state[i] < tbl.length ? tbl[P.state[i]] : 0;
    }
    world._tzOff = { key: key, P: P, arr: arr };
    return arr;
  };
  G.localHour = function (hour, off) { return (((hour + off) % 24) + 24) % 24; };
  // True when workspace hour `hour` falls in quiet hours for a person whose zone is `off` hours from the workspace.
  G.inQuietFor = function (hour, off, quiet) { return MC.time.inQuiet(G.localHour(hour, off), quiet); };
  // The workspace hour closest to `hour` that is outside quiet hours for that person.
  G.clampHour = function (hour, off, quiet) {
    var lh = G.localHour(hour, off);
    if (!MC.time.inQuiet(lh, quiet)) return hour;
    lh = lh < 12 ? quiet.end : (quiet.start + 23) % 24;
    return G.localHour(lh, -off);
  };
  /* ================= Phase 7 (lane N5): one cap-and-priority model =================
     world.guardrails.caps.rules = [{ id, channel: 'any'|'email'|'sms'|'push', type: 'any'|'marketing'|'lifecycle', max, days }]: no more than `max`
     messages of that type on that channel in any rolling `days` days (24 h each, counted back from the moment of the send). They sit beside the daily
     class caps and the 7-day per-channel limit, and G.capSummary lists all three as one set of rules. The count reads the touch ring (the newest 8
     deliveries per person), so `max` is limited to 8 and the count is exact. Transactional messages (order, shipping) are never held back by any
     rule; the send path counts each time that bypass mattered. A step says what to do when its person is capped (step.onCap):
       wait  hold them at the step until the cap clears (the default; what every journey did before)
       skip  skip this message, record "skipped (cap)" for the person and in the step's stats, and carry on to the next step
       drop  skip it and leave the journey
     Pure functions of the world. */
  G.CAP_CHANNELS = ['any', 'email', 'sms', 'push'];
  G.CAP_TYPES = ['any', 'marketing', 'lifecycle'];
  G.CAP_DAYS = [1, 2, 3, 7, 14, 30];
  G.CAP_MAX_RULES = 8;
  G.ON_CAP = [
    { id: 'wait', label: 'Wait until the cap clears', plain: 'They stay at this step and get the message when the cap allows it.' },
    { id: 'skip', label: 'Skip this message', plain: 'They miss this message, a “skipped (cap)” note is kept, and they move on.' },
    { id: 'drop', label: 'Leave the journey', plain: 'They miss this message and leave the journey.' }
  ];
  G.onCapOf = function (step) { return step && (step.onCap === 'skip' || step.onCap === 'drop') ? step.onCap : 'wait'; };
  function ruleErr(r, k) {
    var at = 'Rule ' + (k + 1) + ': ';
    if (!r || typeof r !== 'object') return at + 'it is empty.';
    if (G.CAP_CHANNELS.indexOf(r.channel) < 0) return at + 'pick email, SMS, push or any channel.';
    if (G.CAP_TYPES.indexOf(r.type) < 0) return at + 'pick marketing, lifecycle or any message type.';
    if (!(isNum(r.max) && Math.floor(r.max) === r.max && r.max >= 1 && r.max <= 8)) return at + 'the most messages is a whole number from 1 to 8.';
    if (G.CAP_DAYS.indexOf(r.days) < 0) return at + 'the window is ' + G.CAP_DAYS.join(', ') + ' days.';
    return null;
  }
  // Error text for a whole list (null when it is fine).
  G.capRulesErr = function (rules) {
    if (!Array.isArray(rules)) return 'Rules are a list.';
    if (rules.length > G.CAP_MAX_RULES) return 'At most ' + G.CAP_MAX_RULES + ' cap rules.';
    for (var i = 0; i < rules.length; i++) { var e = ruleErr(rules[i], i); if (e) return e; }
    return null;
  };
  // The stored rules, cleaned: [{ id, channel, type, max, days, hours, chIdx }]. Bad rows are dropped.
  G.capRules = function (world) {
    var raw = (world && world.guardrails && world.guardrails.caps && world.guardrails.caps.rules) || [], out = [];
    for (var i = 0; i < raw.length; i++) {
      if (ruleErr(raw[i], i)) continue;
      var r = raw[i];
      out.push({ id: typeof r.id === 'string' && r.id ? r.id : 'r' + (i + 1), channel: r.channel, type: r.type, max: r.max, days: r.days, hours: r.days * 24,
        chIdx: r.channel === 'any' ? -1 : MC.CH.IDX[r.channel] });
    }
    return out;
  };
  // The rules that apply to a message of class `cls` (marketing or lifecycle).
  G.rulesFor = function (rules, cls) { return rules.filter(function (r) { return r.type === 'any' || r.type === cls; }); };
  // The first rule this person has already reached for a send on channel index `ci` at tick `t` (null when none). `list` is ctx.rules or ctx.bypass.
  G.ruleHit = function (ctx, list, P, i, t, ci) {
    if (!list || !list.length || !P.touchC) return null;
    for (var q = 0; q < list.length; q++) {
      var r = list[q];
      if (r.chIdx >= 0 && r.chIdx !== ci) continue;
      var lo = t - r.hours, n = 0;
      for (var j = 0; j < 8; j++) {
        var k = i * 8 + j, c = P.touchC[k];
        if (c < 0 || P.touchCh[k] > 2 || P.touchT[k] <= lo || P.touchT[k] > t) continue;
        if (r.chIdx >= 0 && P.touchCh[k] !== r.chIdx) continue;
        if (r.camp !== undefined && c !== r.camp) continue;   // P7B-W3: a program's own frequency rule
        var cl = ctx.clsOf ? ctx.clsOf[c] : 'marketing';
        if (cl === 'transactional') continue;
        if (r.type !== 'any' && cl !== r.type) continue;
        n++;
      }
      if (n >= r.max) return r;
    }
    return null;
  };
  var CH_NAME = { any: 'any channel', email: 'email', sms: 'SMS', push: 'push' };
  var TYPE_NAME = { any: 'marketing and lifecycle', marketing: 'marketing', lifecycle: 'lifecycle' };
  G.ruleText = function (r) {
    return 'No more than ' + r.max + ' ' + (TYPE_NAME[r.type] || r.type) + ' message' + (r.max === 1 ? '' : 's') + ' to a person on ' + (CH_NAME[r.channel] || r.channel) + ' in ' + (r.days === 1 ? 'a day' : r.days + ' days') + '.';
  };
  // Every limit in force as one list, so people see one model: the 7-day per-channel limit, the daily class caps and the custom rules.
  // Each row: { id, source: 'weekly'|'daily'|'rule', channel, type, max, days, text }. max 0 means "not set".
  G.capSummary = function (world) {
    var g = (world && world.guardrails) || {}, fc = g.freqCap || { email: 4, sms: 2, push: 5 }, c = G.caps(world), out = [];
    ['email', 'sms', 'push'].forEach(function (ch) { out.push({ id: 'weekly-' + ch, source: 'weekly', channel: ch, type: 'any', max: fc[ch] || 0, days: 7, text: 'No more than ' + (fc[ch] || '–') + ' ' + CH_NAME[ch] + ' messages a person in 7 days, across every campaign.' }); });
    ['marketing', 'lifecycle'].forEach(function (t) { out.push({ id: 'daily-' + t, source: 'daily', channel: 'any', type: t, max: c[t], days: 1, text: c[t] ? 'No more than ' + c[t] + ' ' + t + ' message' + (c[t] === 1 ? '' : 's') + ' a person a day.' : 'No daily cap on ' + t + ' messages.' }); });
    c.rules.forEach(function (r) { out.push({ id: r.id, source: 'rule', channel: r.channel, type: r.type, max: r.max, days: r.days, text: G.ruleText(r) }); });
    return out;
  };
  // How many of the first `n` people (or everyone) are at a cap right now, per source: a plain "who is held" number for the settings page.
  G.capPressure = function (world) {
    var P = world.profiles, n = P.n, t = world.meta.tick, ctx = { clsOf: [] }, all = world.campaigns.all || world.campaigns.order, i, j;
    for (j = 0; j < all.length; j++) ctx.clsOf[j] = G.messageClass(world.campaigns.byId[all[j]]);
    var rules = G.capRules(world), held = 0, byRule = {};
    for (i = 0; i < n; i++) {
      var hit = null;
      for (var ci = 0; ci < 3 && !hit; ci++) hit = G.ruleHit(ctx, rules, P, i, t, ci);
      if (hit) { held++; byRule[hit.id] = (byRule[hit.id] || 0) + 1; }
    }
    return { held: held, byRule: byRule, people: n };
  };
})();
