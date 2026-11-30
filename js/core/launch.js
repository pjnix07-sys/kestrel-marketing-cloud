/* Marketing Cloud - campaign lifecycle (Phase 4, lane D): MC.launch.
   Everything between "I wrote a draft" and "what did we learn": readiness checks that agents run and tick with evidence,
   a forecast built from comparable finished campaigns, staged rollout (start with a share, release the rest if results hold),
   and the post-campaign review the Insight Analyst publishes and the Planner can use for the next brief.
   Selectors are pure over the world; the catalog block "launch" at the bottom holds the logged actions.
   Works the same in the sample and in a real workspace: it only reads the workspace's own campaigns, variants and metrics. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var L = MC.launch = MC.launch || {};
  var assign = Object.assign;

  var AGENT = 'agent:planner';          // who ticks the checks (shown as Campaign Manager)
  var CHECK_ITEMS = ['test', 'links', 'legal', 'consent', 'creative'];
  var LEGAL_IDS = { claims: 1, scarcity: 1, offer: 1, urgency: 1, optout: 1 };
  var STAGE_REALISED = 0.6;              // share of a person's eventual revenue that lands inside the first day of a stage
  var STAGE_MIN_SENDS = 20;              // fewer owned sends than this is too little to judge a stage
  L.AGENT = AGENT;

  function C() { return MC.catalog; }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function camp(w, id) { return w && w.campaigns && w.campaigns.byId[id] || null; }
  function sortedKeys(o) { return Object.keys(o || {}).sort(); }
  function money(x, compact) { return MC.fmt.money(x, compact ? { compact: true } : undefined); }
  function pct(x, dp) { return MC.fmt.pct(x, dp === undefined ? 0 : dp); }
  function num(x) { return MC.fmt.num(Math.round(x)); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : b); }
  function isReal(w) { return !!(w && w.meta && w.meta.real); }
  function chName(ch) { try { return (MC.CH.LABEL && MC.CH.LABEL[ch]) || ch; } catch (e) { return ch; } }
  function chLower(ch) { return ch === 'sms' ? 'SMS' : String(chName(ch)).toLowerCase(); }
  function list(a) { return a.length < 3 ? a.join(' and ') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  // Two significant figures from $1,000 up, so a range reads "$24k to $34k" and not "$24,317 to $33,982".
  function round2(x) {
    if (!(x >= 1000)) return Math.round(x / 10) * 10;
    var p = Math.pow(10, Math.floor(Math.log(x) / Math.LN10) - 1);
    return Math.round(x / p) * p;
  }

  function activeVariants(world, c) {
    return C().variantsOf(world, c.id).filter(function (v) {
      return v.status !== 'retired' && (c.channels || []).indexOf(v.channel) >= 0;
    });
  }

  /* ======================= readiness: agents run the checks ======================= */
  // check(world, campaign) -> [{ item, label, agent, status: 'pass'|'exception'|'waiting'|'manual', evidence, detail, fix }]
  //   pass       the agent verified it; evidence says what it looked at
  //   exception  something needs a person; detail says what, fix names the one-click path ('review', 'approve', 'open-content')
  //   waiting    a reviewer has been asked
  //   manual     nothing an agent can verify here (shown as a plain checklist row)
  L.checks = function (world, c) {
    var vs = activeVariants(world, c), out = [], r = (c && c.readiness) || {};
    var brand = (world.guardrails && world.guardrails.brand) || {};
    function add(item, status, evidence, detail, fix) { out.push({ item: item, status: status, evidence: evidence || '', detail: detail || '', fix: fix || null }); }

    // creative approved
    var notApproved = vs.filter(function (v) { return C().reviewOf(v) !== 'approved'; });
    if (!vs.length) add('creative', 'exception', '', 'This campaign has no messages yet.', { kind: 'open-content' });
    else if (notApproved.length) add('creative', 'exception', '', plural(notApproved.length, 'message is', 'messages are') + ' not approved yet: ' +
      list(notApproved.slice(0, 4).map(function (v) { return chLower(v.channel) + ' ' + v.name; })) + (notApproved.length > 4 ? ' and more' : '') + '.', { kind: 'approve', ids: notApproved.map(function (v) { return v.id; }) });
    else {
      // Approved copy still has to look right on every device: the preview check (MC.preview) lists what to fix where.
      var pc = null;
      try { pc = MC.preview && MC.preview.checkCampaign ? MC.preview.checkCampaign(world, c.id) : null; } catch (e) { pc = null; }
      if (pc && !pc.ok) add('creative', 'exception', '', 'Approved, but the device preview found ' + (pc.summary || 'something to fix') + '.', { kind: 'open-content' });
      else add('creative', 'pass', 'All ' + vs.length + ' messages are approved' + (pc ? ' and look right on every device' : ' in Content Studio') + '.');
    }

    // claims, offer terms and sign-off wording (the legal item)
    var flagged = null, checked = 0;
    if (MC.copy && typeof MC.copy.check === 'function') {
      vs.forEach(function (v) {
        checked++;
        MC.copy.check(v, brand).forEach(function (x) {
          if (!LEGAL_IDS[x.id] || x.status === 'pass') return;
          if (!flagged || (x.status === 'fail' && flagged.x.status !== 'fail')) flagged = { v: v, x: x };
        });
      });
    }
    var nClaims = (brand.claims && brand.claims.length) || 0;
    if (!MC.copy || typeof MC.copy.check !== 'function') add('legal', 'manual', '', 'Claims can’t be checked automatically here.');
    else if (flagged) {
      var asked = r.legal && r.legal.requested;
      add('legal', asked ? 'waiting' : 'exception', '', chLower(flagged.v.channel) + ' ' + flagged.v.name + ': ' + flagged.x.label + '. ' + flagged.x.detail,
        asked ? { kind: 'waiting', tick: r.legal.requested } : { kind: 'review' });
    } else add('legal', 'pass', 'Read ' + plural(checked, 'message', 'messages') + ' for claims, offer terms, deadlines and opt-out wording' + (nClaims ? ' against ' + plural(nClaims, 'approved claim', 'approved claims') : '') + '. Nothing outside the approved list.');

    // consent
    var pf = null;
    try { pf = MC.guardrails && MC.guardrails.preflight ? MC.guardrails.preflight(world, c) : null; } catch (e) { pf = null; }
    var cs = pf && pf.filter(function (x) { return x.id === 'consent'; })[0];
    if (!cs) add('consent', 'manual', '', 'Consent coverage can’t be checked automatically here.');
    else if (cs.status === 'pass') add('consent', 'pass', cs.detail);
    else add('consent', 'exception', '', cs.detail, { kind: 'audience' });

    // links: lane C exposes MC.links.check(world, campaignId); without it this stays a plain checklist row
    var lk = null;
    if (MC.links && typeof MC.links.check === 'function') { try { lk = MC.links.check(world, c.id); } catch (e) { lk = null; } }
    if (lk === null || lk === undefined) add('links', 'manual', '', 'The link check isn’t available yet. Open the links and mark this done by hand.');
    else {
      var ok = lk === true || lk.ok === true || lk.pass === true || lk.status === 'pass' || (lk.ok === undefined && lk.pass === undefined && !lk.status && !(lk.issues || lk.problems || []).length);
      var issues = (lk && (lk.issues || lk.problems || lk.errors)) || [];
      var txt = lk && typeof lk === 'object' ? (lk.detail || lk.summary || lk.text || '') : '';
      if (ok) add('links', 'pass', txt || 'Every link opens, carries its campaign tags and lands on a published page.');
      else add('links', 'exception', '', txt || (issues.length ? String(issues[0].text || issues[0].detail || issues[0]) : 'A link needs attention.'), { kind: 'links' });
    }

    // test send
    if (!vs.length) add('test', 'exception', '', 'There is nothing to send yet.', { kind: 'open-content' });
    else if (isReal(world)) add('test', 'manual', '', 'Send the test to your seed list from here; the real send goes out through your connected account.');
    else add('test', 'pass', 'Sent each of ' + plural(vs.length, 'message', 'messages') + ' to the ' + C().SEED_COUNT + ' seed addresses.');

    var by = {};
    out.forEach(function (x) { by[x.item] = x; x.label = C().READY_LABEL[x.item]; x.agent = AGENT; });
    return CHECK_ITEMS.map(function (k) { return by[k]; }).filter(Boolean);
  };

  // What the agents would change right now: checks that pass and are not ticked, and agent ticks whose evidence has gone.
  L.pending = function (world, c) {
    var r = (c && c.readiness) || {}, out = [];
    if (!c || (c.status !== 'draft')) return out;
    L.checks(world, c).forEach(function (x) {
      var st = r[x.item] || {};
      if (x.status === 'pass' && !st.done) out.push({ item: x.item, to: 'done', check: x });
      else if (x.status !== 'pass' && x.status !== 'manual' && st.done && /^agent:/.test(st.by || '')) out.push({ item: x.item, to: 'open', check: x });
    });
    return out;
  };

  // Counts for the card: how many the agents have ticked, how many need you.
  L.summary = function (world, c) {
    var r = (c && c.readiness) || {}, checks = L.checks(world, c), s = { total: checks.length, done: 0, byAgents: 0, exceptions: [], manual: [], waiting: [] };
    checks.forEach(function (x) {
      var st = r[x.item] || {};
      if (st.done) { s.done++; if (/^agent:/.test(st.by || '')) s.byAgents++; }
      else if (x.status === 'exception') s.exceptions.push(x);
      else if (x.status === 'waiting') s.waiting.push(x);
      else if (x.status === 'manual') s.manual.push(x);
    });
    return s;
  };

  /* ======================= forecast ======================= */
  function audienceSize(world, c) {
    var n = 0, s = c.segmentId && world.segments.byId[c.segmentId];
    if (s && isNum(s.count)) n += s.count;
    (c.include || []).forEach(function (id) { var x = world.segments.byId[id]; if (x && isNum(x.count)) n += x.count; });
    return n;
  }
  function daysOf(c) { return Math.max(1, ((c.endTick || 0) - (c.startTick || 0)) / 24); }
  // forecast(world, campaign) -> { ok, lo, mid, hi, n, size, basis[], chance, text, why }
  // Revenue per person on finished campaigns the workspace has run, weighted by how alike they are (same goal, shared channels),
  // times this campaign's audience. With no finished campaign there is nothing honest to say, so it says so.
  L.forecast = function (world, c) {
    var none = function (why) { return { ok: false, lo: null, mid: null, hi: null, n: 0, size: 0, basis: [], chance: null, text: why, why: why }; };
    if (!c) return none('No campaign.');
    var size = audienceSize(world, c);
    if (!(size > 0)) return none('Pick an audience to see what to expect.');
    var comps = [];
    (world.campaigns.order || []).forEach(function (id) {
      var o = camp(world, id);
      if (!o || o.id === c.id || o.status !== 'completed' || o.program) return;
      var m = MC.metrics && MC.metrics.campaign ? MC.metrics.campaign(world, id) : null;
      var E = world.enroll && world.enroll[id], people = E && E.entered > 0 ? E.entered : audienceSize(world, o);
      if (!m || !(m.revenue > 0) || !(people > 0)) return;
      var shared = (o.channels || []).filter(function (ch) { return (c.channels || []).indexOf(ch) >= 0; }).length;
      var union = (o.channels || []).length + (c.channels || []).length - shared;
      var w = 0.4 + (o.goal && o.goal.type === c.goal.type ? 0.3 : 0) + 0.3 * (union ? shared / union : 0);
      var lenAdj = Math.pow(daysOf(c) / daysOf(o), 0.35);   // a longer run earns more, but not in proportion
      // Revenue scales with both the audience and the spend: take the geometric mean of the two per-unit views.
      var ppA = m.revenue / people, bud = o.budget && o.budget.total > 0 && c.budget && c.budget.total > 0 ? m.revenue / o.budget.total * (c.budget.total / size) : null;
      var pp = bud && bud > 0 ? Math.sqrt(ppA * bud) : ppA;
      comps.push({ id: id, name: o.name, revenue: m.revenue, people: people, perPerson: pp * lenAdj, weight: w });
    });
    if (!comps.length) return none(isReal(world)
      ? 'No finished campaign in this workspace yet, so there is nothing to base a forecast on. It appears after your first campaign completes.'
      : 'No finished campaign to compare with yet.');
    var sw = 0, sp = 0;
    comps.forEach(function (x) { sw += x.weight; sp += x.weight * x.perPerson; });
    var pp = sp / sw, mid = pp * size, spread;
    if (comps.length >= 3) {
      var v = 0; comps.forEach(function (x) { v += x.weight * Math.pow(x.perPerson - pp, 2); });
      spread = Math.max(0.15, Math.min(0.5, Math.sqrt(v / sw) / pp));
    } else if (comps.length === 2) {
      spread = Math.max(0.2, Math.min(0.5, Math.abs(comps[0].perPerson - comps[1].perPerson) / (comps[0].perPerson + comps[1].perPerson)));
    } else spread = 0.35;
    var lo = round2(mid * (1 - spread)), hi = round2(mid * (1 + spread));
    mid = round2(mid);
    var chance = null, target = c.goal && c.goal.type === 'revenue' && c.goal.target > 0 ? c.goal.target : null;
    if (target) {
      var sd = Math.max(1, (hi - lo) / 2.56);
      chance = Math.max(0, Math.min(1, MC.util.normCdf ? MC.util.normCdf((mid - target) / sd) : (mid >= target ? 0.6 : 0.3)));
    }
    var names = comps.slice().sort(function (a, b) { return b.weight - a.weight; }).slice(0, 3).map(function (x) { return x.name; });
    var text = 'Expected ' + money(lo, true) + ' to ' + money(hi, true) + ' in revenue from ' + num(size) + ' people, based on ' +
      (comps.length === 1 ? 'one finished campaign (' + names[0] + ')' : plural(comps.length, 'finished campaign', 'finished campaigns')) + '.';
    return { ok: true, lo: lo, mid: mid, hi: hi, n: comps.length, size: size, basis: comps, chance: chance, target: target, text: text,
      why: 'Revenue per person on ' + list(names) + (comps.length > 3 ? ' and ' + (comps.length - 3) + ' more' : '') + ', weighted by how alike they are, times ' + num(size) + ' people. The range is how far those campaigns differ from each other.' };
  };

  /* ======================= staged rollout ======================= */
  L.ROLLOUT_PCTS = [10, 20, 25, 50];
  L.ROLLOUT_HOURS = [4, 24, 48, 72];   /* P8-F: 4 hours added; any whole number of hours from 1 to 168 is accepted as a custom read window */
  L.RAMP_STEPS = [5, 10, 25, 50, 75];
  L.STOP_DEFAULT = 1;   // stop the ramp when more than this share of those messaged unsubscribe
  L.rolloutText = function (ro) {
    if (!ro) return '';
    if (ro.state === 'released') return 'Started with ' + ro.pct + '% and released the rest' + (ro.result ? ': ' + ro.result.text : '.');
    if (ro.state === 'held') return 'Holding at ' + ro.pct + '%' + (ro.result ? ': ' + ro.result.text : '.');
    var win = ro.hours % 24 === 0 ? plural(ro.hours / 24, 'day', 'days') : ro.hours + ' hours';
    if (ro.ramp && ro.ramp.length > 1) return 'Stage ' + ((ro.stageIdx || 0) + 1) + ' of ' + (ro.ramp.length + 1) + ': ' + ro.pct + '% now, then ' + ro.ramp.slice((ro.stageIdx || 0) + 1).map(function (x) { return x + '%'; }).concat(['everyone']).join(', ') + ', each after a ' + win + ' read' + (ro.stop ? '; stops if more than ' + ro.stop.unsubPct + '% unsubscribe' : '') + (ro.ask ? '; you decide each release.' : '.');
    return 'Starts with ' + ro.pct + '% for ' + win + ', then ' + (ro.ask ? 'asks you whether to release the rest' : 'the rest if results hold') + (ro.stop ? ' (stops if more than ' + ro.stop.unsubPct + '% unsubscribe)' : '') + '.';
  };
  // When is stage one over, and did it hold up? Returns null while it is too early to judge.
  // { state: 'released'|'held', result: { revenue, expected, sends, text } }
  L.rolloutVerdict = function (world, c, tick) {
    var ro = c && c.rollout;
    if (!ro || ro.state !== 'stage' || c.status !== 'live') return null;
    var end = (ro.liveTick !== undefined && ro.liveTick !== null ? ro.liveTick : c.startTick) + ro.hours;
    if (tick < end) return null;
    var m = MC.metrics && MC.metrics.campaign ? MC.metrics.campaign(world, c.id) : null;
    if (!m) return null;
    /* P8-F: the guardrail stop reads the unsubscribe rate first, whatever the revenue says */
    if (ro.stop && m.sent >= STAGE_MIN_SENDS && m.unsubs / m.sent * 100 > ro.stop.unsubPct)
      return { state: 'held', result: { revenue: Math.round(m.revenue || 0), expected: null, sends: Math.round(m.sent), stopped: true, text: 'stopped: ' + (m.unsubs / m.sent * 100).toFixed(1) + '% of ' + num(m.sent) + ' people unsubscribed, above your stop at ' + ro.stop.unsubPct + '%.' } };
    var rev = 0, sends = 0;
    sortedKeys(m.byChannel).forEach(function (ch) { var x = m.byChannel[ch]; if (MC.CH.OWNED.indexOf(ch) >= 0) { rev += x.revenue || 0; sends += x.sends || 0; } });
    var expected = ro.forecast && isNum(ro.forecast.lo) ? ro.forecast.lo * (ro.pct / 100) * STAGE_REALISED : null;
    var base = { revenue: Math.round(rev), expected: expected === null ? null : Math.round(expected), sends: Math.round(sends) };
    if (sends < STAGE_MIN_SENDS) {
      if (tick < end + ro.hours * 2) return null;   // give it more time to send
      return { state: 'held', result: assign(base, { text: 'only ' + num(sends) + ' messages went out, too few to judge.' }) };
    }
    if (expected === null) {
      if (rev <= 0 && sends >= 200) return { state: 'held', result: assign(base, { text: 'no orders from ' + num(sends) + ' messages, and no forecast to compare with.' }) };
      return L.afterPass(ro, { state: 'released', result: assign(base, { text: money(rev, true) + ' so far from ' + num(sends) + ' messages; no forecast to compare with, so the rest goes out.' }) });
    }
    if (rev + 1e-9 < expected) return { state: 'held', result: assign(base, { text: money(rev, true) + ' so far, below the ' + money(expected, true) + ' it needed to be on track.' }) };
    var pass = { state: 'released', result: assign(base, { text: money(rev, true) + ' from stage one, on track for ' + money(expected, true) + '.' }) };
    return L.afterPass(ro, pass);
  };
  // P8-F: a pass moves to the next ramp stage, or waits for a decision when the campaign asks first.
  L.afterPass = function (ro, pass) {
    if (ro.ramp && (ro.stageIdx || 0) < ro.ramp.length - 1) return { state: ro.ask ? 'held' : 'advance', result: assign({}, pass.result, { passed: true, text: pass.result.text + (ro.ask ? ' Waiting for your decision to move to ' + ro.ramp[(ro.stageIdx || 0) + 1] + '%.' : ' Moving to ' + ro.ramp[(ro.stageIdx || 0) + 1] + '%.') }) };
    if (ro.ask) return { state: 'held', result: assign({}, pass.result, { passed: true, text: pass.result.text + ' Waiting for your decision to send the rest.' }) };
    return pass;
  };

  /* ======================= post-campaign review ======================= */
  var TONE_WORD = { practical: 'practical', adventurous: 'adventurous', warm: 'warm', urgent: 'urgent' };
  var OFFER_WORD = { none: 'no offer', freeship: 'free shipping', pct15: '15% off', pct25: '25% off', gift: 'a free gift' };
  function goalValue(world, c) {
    try { var s = MC.select.campaignStats(world, c.id); return s && s.goal ? s.goal.value : null; } catch (e) { return null; }
  }
  function goalFmt(type, x) {
    if (!isNum(x)) return '-';
    if (type === 'revenue') return money(x, true);
    return num(x);
  }
  // review(world, campaignId) -> null until the campaign has finished, else a short, plain write-up with the numbers behind it.
  L.review = function (world, cid) {
    var c = camp(world, cid);
    if (!c || c.status !== 'completed') return null;
    var m = MC.metrics && MC.metrics.campaign ? MC.metrics.campaign(world, cid) : null;
    if (!m) return null;
    var gv = goalValue(world, c), target = c.goal && c.goal.target, hit = isNum(gv) && target > 0 ? gv / target : null;
    var rec = null; try { rec = MC.metrics.reconcile ? MC.metrics.reconcile(world, { campaignId: cid }) : null; } catch (e) { rec = null; }
    var out = { id: cid, name: c.name, goal: { type: c.goal.type, actual: gv, target: target, hit: hit }, credited: m.revenue, rec: rec, worked: [], next: [], suggest: {}, rows: { channels: [], angles: [] } };

    // channels
    var rows = sortedKeys(m.byChannel).map(function (ch) {
      var x = m.byChannel[ch], paid = !!x.paid;
      return { ch: ch, paid: paid, revenue: x.revenue || 0, cost: x.cost || 0, sends: x.sends || 0, orders: x.conversions || 0,
        perSend: !paid && x.sends > 0 ? (x.revenue || 0) / x.sends : null, roas: paid && x.cost > 0 ? (x.revenue || 0) / x.cost : null };
    });
    out.rows.channels = rows;
    var totalRev = rows.reduce(function (s, r) { return s + r.revenue; }, 0);
    var topCh = rows.slice().sort(function (a, b) { return b.revenue - a.revenue; })[0];
    var ranked = MC.metrics.rankChannels ? MC.metrics.rankChannels(rows.filter(function (r) { return r.paid; }).map(function (r) { return { ch: r.ch, cost: r.cost, conv: r.orders, roas: r.roas }; })) : null;
    if (topCh && totalRev > 0) out.worked.push({ kind: 'channel', text: chName(topCh.ch) + ' brought the most: ' + money(topCh.revenue, true) + ', ' + pct(topCh.revenue / totalRev) + ' of the credited revenue.' });
    if (ranked && ranked.ranked.length > 1) {
      var bR = ranked.ranked[0], wR = ranked.ranked[ranked.ranked.length - 1];
      out.worked.push({ kind: 'paid', text: 'Of the paid channels, ' + chLower(bR.ch) + ' returned ' + MC.fmt.ratio(bR.roas) + ' on spend and ' + chLower(wR.ch) + ' ' + MC.fmt.ratio(wR.roas) + '.' });
      out.next.push('Move paid budget from ' + chLower(wR.ch) + ' to ' + chLower(bR.ch) + '.');
    }
    var ownedRows = rows.filter(function (r) { return !r.paid && r.perSend !== null && r.sends >= 200; }).sort(function (a, b) { return b.perSend - a.perSend; });
    // channel order for the next brief: owned by return per send, then paid by return on spend
    var chOrder = ownedRows.map(function (r) { return r.ch; });
    (ranked ? ranked.ranked : []).forEach(function (r) { if (chOrder.indexOf(r.ch) < 0) chOrder.push(r.ch); });
    if (chOrder.length) out.suggest.channels = chOrder;

    // angle (tone) by conversions per send, over every variant that was sent
    var tones = {};
    c.channels.forEach(function (ch) {
      var vs = [];
      try { vs = MC.select.variantStats(world, cid, ch) || []; } catch (e) { vs = []; }
      vs.forEach(function (r) {
        var v = world.variants.byId[r.id], tone = (v && v.tone) || null;
        if (!tone || !(r.sends > 0)) return;
        var t = tones[tone] || (tones[tone] = { tone: tone, sends: 0, conv: 0, revenue: 0 });
        t.sends += r.sends; t.conv += r.conv; t.revenue += r.revenue;
      });
    });
    var ta = sortedKeys(tones).map(function (k) { return tones[k]; }).filter(function (t) { return t.sends >= 300; });
    out.rows.angles = ta;
    if (ta.length > 1) {
      ta.sort(function (a, b) { return (b.conv / b.sends) - (a.conv / a.sends); });
      var bt = ta[0], wt = ta[ta.length - 1], rb = bt.conv / bt.sends, rw = wt.conv / wt.sends;
      if (rb > rw * 1.15 && bt.conv >= 10) {
        out.worked.push({ kind: 'angle', text: 'The ' + (TONE_WORD[bt.tone] || bt.tone) + ' tone converted ' + pct(rb, 2) + ' of sends against ' + pct(rw, 2) + ' for the ' + (TONE_WORD[wt.tone] || wt.tone) + ' tone.' });
        out.suggest.tone = bt.tone;
        out.next.push('Write the next one in a ' + (TONE_WORD[bt.tone] || bt.tone) + ' tone.');
      }
    } else if (ta.length === 1) out.suggest.tone = ta[0].tone;

    // audience
    var seg = c.segmentId && world.segments.byId[c.segmentId], E = world.enroll && world.enroll[cid];
    if (seg && E && E.entered > 0 && m.revenue > 0) {
      out.worked.push({ kind: 'audience', text: seg.name + ': ' + money(m.revenue / E.entered) + ' credited per person across ' + num(E.entered) + ' people.' });
      out.next.push('Reuse the “' + seg.name + '” audience and leave out anyone who bought during the campaign.');
    }

    // credited vs incremental
    if (rec && rec.ready && isNum(rec.incremental)) {
      out.worked.push({ kind: 'incremental', text: rec.incremental > 0
        ? money(m.revenue, true) + ' credited; about ' + money(rec.incremental, true) + ' of it was added by the campaign (range ' + money(Math.max(0, rec.incrementalLo), true) + ' to ' + money(rec.incrementalHi, true) + ') against the held-out group.'
        : money(m.revenue, true) + ' credited, but the held-out group did as well, so none of it can be shown to be added by the campaign.' });
      if (rec.band === 'unclear' || (isNum(rec.liftPct) && rec.liftPct <= 0)) out.next.push('The holdout did about as well, so test a different offer or message before sending this audience the same thing.');
    } else out.worked.push({ kind: 'incremental', text: money(m.revenue, true) + ' credited. ' + (rec ? rec.text.replace(/^.*?; /, '') : 'The holdout comparison needs more data.') });

    // offer
    var off = c.offer || 'none';
    out.suggest.offer = off;
    if (off !== 'none' && rec && rec.ready && rec.band === 'unclear') { out.next.push('A smaller offer may do the same job: ' + (OFFER_WORD[off] || off) + ' did not clearly beat the holdout.'); if (off === 'pct25') out.suggest.offer = 'pct15'; }

    // goal
    if (hit !== null) {
      var miss = hit < 1;
      out.headline = c.name + ' reached ' + pct(hit) + ' of its goal (' + goalFmt(c.goal.type, gv) + ' of ' + goalFmt(c.goal.type, target) + ').';
      if (miss) out.next.push('The goal was missed by ' + goalFmt(c.goal.type, target - gv) + '. Set the next target nearer ' + goalFmt(c.goal.type, gv) + ' or give it more budget.');
      else out.next.push('The goal was beaten. A slightly higher target is fair next time.');
    } else out.headline = c.name + ' finished with ' + money(m.revenue, true) + ' credited.';
    out.next = out.next.slice(0, 4);
    out.worked = out.worked.slice(0, 5);
    out.text = out.headline + ' ' + out.worked.map(function (x) { return x.text; }).join(' ');
    return out;
  };
  // Finished campaigns the Planner can learn from, newest first.
  L.learnable = function (world) {
    var out = [];
    (world.campaigns.order || []).forEach(function (id) {
      var c = camp(world, id);
      if (!c || c.status !== 'completed' || c.program) return;
      var rv = L.review(world, id);
      if (rv) out.push({ id: id, name: c.name, endTick: c.endTick, review: rv });
    });
    return out.sort(function (a, b) { return b.endTick - a.endTick; });
  };
  // Apply a review's suggestions to a brief (offer, tone, channel order) and say what changed.
  L.applyLearning = function (world, brief, cid) {
    var rv = L.review(world, cid), b = assign({}, brief), said = [];
    if (!rv) return { brief: b, said: said };
    if (rv.suggest.offer && rv.suggest.offer !== b.offer) { b.offer = rv.suggest.offer; said.push('offer: ' + (OFFER_WORD[rv.suggest.offer] || rv.suggest.offer)); }
    if (rv.suggest.tone && rv.suggest.tone !== b.tone) { b.tone = rv.suggest.tone; said.push('tone: ' + (TONE_WORD[rv.suggest.tone] || rv.suggest.tone)); }
    if (rv.suggest.channels && rv.suggest.channels.length) {
      var keep = (b.channels || []).slice();
      rv.suggest.channels.forEach(function (ch) { if (keep.indexOf(ch) < 0 && MC.CH.OWNED.indexOf(ch) >= 0) keep.push(ch); });
      if (keep.length !== (b.channels || []).length) { b.channels = keep; said.push('channels: ' + list(keep.map(chLower))); }
    }
    b.learnedFrom = cid;
    return { brief: b, said: said, review: rv };
  };

  /* ======================= catalog block "launch": logged actions ======================= */
  var Cat = MC.catalog;
  if (Cat && Cat.define && Cat._h) {
    var H = Cat._h;
    var cname = function (world, id) { var c = camp(world, id); return c ? c.name : id; };
    var patchCamp = function (world, c, ctx, patch) { H.putIn(world, 'campaigns', H.stamp(c, ctx, patch)); };

    // Agents tick what they can verify, with evidence; reopen their own ticks when the evidence has gone.
    Cat.define('launch/runChecks', {
      by: ['user'],
      label: 'Run launch checks',
      entity: function (p) { return { kind: 'campaign', id: p.id }; },
      validate: function (world, p) {
        var c = camp(world, p.id);
        if (!c) return 'That campaign no longer exists.';
        if (c.status !== 'draft') return 'Checks run on drafts.';
        if (!L.pending(world, c).length) return 'Nothing to update.';
        return null;
      },
      reduce: function (world, p, ctx) {
        var c = camp(world, p.id), r = assign({}, c.readiness);
        L.pending(world, c).forEach(function (x) {
          var cur = assign({ done: false, owner: Cat.READY_OWNER[x.item] }, r[x.item]);
          if (x.to === 'done') {
            cur.done = true; cur.by = AGENT; cur.tick = ctx.tick; cur.note = x.check.evidence; cur.evidence = x.check.evidence;
            if (x.item === 'test') cur.note = 'Test sent to ' + Cat.SEED_COUNT + ' seed addresses';
          } else { cur.done = false; cur.by = null; cur.tick = ctx.tick; cur.note = 'Reopened: ' + x.check.detail; cur.evidence = null; }
          r[x.item] = cur;
        });
        patchCamp(world, c, ctx, { readiness: r });
      },
      inverse: function (world, p) {
        var c = camp(world, p.id);
        return c ? [{ type: 'launch/restoreChecks', payload: { id: p.id, readiness: MC.util.clone(c.readiness || {}) } }] : [];
      },
      describe: function (world, p) { return 'Ran the launch checks on “' + cname(world, p.id) + '”'; }
    });
    Cat.define('launch/restoreChecks', {
      by: ['user'],
      label: 'Restore launch checks',
      validate: function (world, p) { return camp(world, p.id) ? null : 'That campaign no longer exists.'; },
      reduce: function (world, p, ctx) { patchCamp(world, camp(world, p.id), ctx, { readiness: MC.util.clone(p.readiness || {}) }); },
      inverse: function () { return []; },
      describe: function (world, p) { return 'Restored the launch checks on “' + cname(world, p.id) + '”'; }
    });

    // The claims check flagged something: hand it to the legal reviewer instead of a person deciding alone.
    Cat.define('launch/requestReview', {
      by: ['user'],
      label: 'Ask Legal to review',
      entity: function (p) { return { kind: 'campaign', id: p.id }; },
      validate: function (world, p) {
        var c = camp(world, p.id);
        if (!c) return 'That campaign no longer exists.';
        if (c.status !== 'draft') return 'Reviews are requested on drafts.';
        var x = L.checks(world, c).filter(function (k) { return k.item === 'legal'; })[0];
        if (!x || x.status !== 'exception') return 'Nothing is flagged for legal.';
        return null;
      },
      reduce: function (world, p, ctx) {
        var c = camp(world, p.id), r = assign({}, c.readiness);
        var x = L.checks(world, c).filter(function (k) { return k.item === 'legal'; })[0];
        r.legal = assign({ done: false, owner: 'legal' }, r.legal, { done: false, owner: 'legal', requested: ctx.tick, note: x ? x.detail : null });
        patchCamp(world, c, ctx, { readiness: r });
        Cat.addFeed(world, { tick: ctx.tick, kind: 'campaign', entity: { kind: 'campaign', id: c.id }, tone: 'warn',
          text: 'The claims check flagged “' + c.name + '” and sent it to Legal: ' + (x ? x.detail : '') });
      },
      inverse: function (world, p) {
        var c = camp(world, p.id);
        return c ? [{ type: 'launch/restoreChecks', payload: { id: p.id, readiness: MC.util.clone(c.readiness || {}) } }] : [];
      },
      describe: function (world, p) { return 'You asked Legal to review “' + cname(world, p.id) + '”'; }
    });

    // Staged rollout. Set it on a draft or scheduled campaign (user), judged when stage one ends (sim), released on a decision (user or agent).
    //   { id, pct, hours }   start with pct% for hours, then the rest if results hold
    //   { id, off: true }    send to everyone at once
    //   { id, state }        'released' (user/agent, from held or stage) or, from the send path, 'released'/'held' with result
    //   { id, restore }      undo: put back a previous rollout (or null)
    Cat.define('campaign/setRollout', {
      by: ['user', 'sim', 'agent:*'],
      label: 'Change staged rollout',
      entity: function (p) { return { kind: 'campaign', id: p.id }; },
      validate: function (world, p, ctx) {
        var c = camp(world, p.id);
        if (!c) return 'That campaign no longer exists.';
        if (p.restore !== undefined) return ctx.user ? null : 'Only an undo can do that.';
        var ro = c.rollout || null;
        if (p.state !== undefined) {
          if (p.state !== 'released' && p.state !== 'held' && p.state !== 'advance') return 'Unknown rollout state.';
          if (p.state === 'advance' && ctx.origin !== 'sim' && !ctx.user) return 'Only the send path or you can move to the next stage.';
          if (!ro || (ro.state !== 'stage' && ro.state !== 'held')) return 'This campaign has no staged rollout waiting.';
          if (p.state === 'held' && ctx.origin !== 'sim') return 'Only the send path holds a rollout.';
          if (p.state === 'advance' && !(ro.ramp && (ro.stageIdx || 0) < ro.ramp.length - 1)) return 'There is no next stage.';
          if (c.status !== 'live') return 'Only a live campaign can release the rest.';
          return null;
        }
        if (!ctx.user) return 'Only you can set up a rollout.';
        if (c.status !== 'draft' && c.status !== 'scheduled') return 'The rollout is set before the campaign starts.';
        if (c.program) return 'Always-on programs don’t have a staged rollout.';
        if (p.off) return ro ? null : 'There is no staged rollout to remove.';
        if (p.ramp !== undefined) {   /* P8-F: a ramp such as 10, 50, then everyone */
          if (!Array.isArray(p.ramp) || p.ramp.length < 2 || p.ramp.length > 4 || p.ramp.some(function (x, q) { return L.RAMP_STEPS.indexOf(x) < 0 || (q && x <= p.ramp[q - 1]); })) return 'A ramp is 2 to 4 rising steps from 5, 10, 25, 50 and 75 percent.';
        } else if (L.ROLLOUT_PCTS.indexOf(p.pct) < 0) return 'Start with 10, 20, 25 or 50 percent.';
        if (!(isNum(p.hours) && Math.floor(p.hours) === p.hours && p.hours >= 1 && p.hours <= 168)) return 'Wait 1 to 168 hours before the read.';
        if (p.stop !== undefined && !(p.stop && isNum(p.stop.unsubPct) && p.stop.unsubPct >= 0.1 && p.stop.unsubPct <= 5)) return 'Stop when 0.1 to 5 percent unsubscribe.';
        if (!(c.channels || []).some(function (ch) { return MC.CH.OWNED.indexOf(ch) >= 0; })) return 'Staged rollout needs an email, SMS or push channel.';
        return null;
      },
      reduce: function (world, p, ctx) {
        var c = camp(world, p.id), ro = c.rollout || null, next;
        if (p.restore !== undefined) next = p.restore ? MC.util.clone(p.restore) : null;
        else if (p.state === 'advance') {
          var ni = (ro.stageIdx || 0) + 1;
          next = assign({}, ro, { state: 'stage', stageIdx: ni, pct: ro.ramp[ni], liveTick: ctx.tick, decidedTick: ctx.tick, result: p.result ? MC.util.clone(p.result) : ro.result });
          Cat.addFeed(world, { tick: ctx.tick, kind: 'campaign', entity: { kind: 'campaign', id: c.id }, tone: 'good', text: c.name + ': stage ' + ni + ' held up, so it moves to ' + next.pct + '%. ' + (p.result ? p.result.text : '') });
        }
        else if (p.state !== undefined) {
          next = assign({}, ro, { state: p.state, decidedTick: ctx.tick });
          if (p.result) next.result = MC.util.clone(p.result);
          else if (p.state === 'released' && ctx.origin !== 'sim') next.result = { text: 'released after your decision.' };
        } else if (p.off) next = null;
        else {
          var f = null; try { f = L.forecast(world, c); } catch (e) { f = null; }
          next = { pct: p.ramp ? p.ramp[0] : p.pct, hours: p.hours, state: 'stage', setTick: ctx.tick, forecast: f && f.ok ? { lo: f.lo, mid: f.mid, hi: f.hi } : null };
          if (p.ramp) { next.ramp = p.ramp.slice(); next.stageIdx = 0; }   /* P8-F */
          if (p.ask === true) next.ask = true;
          if (p.stop) next.stop = { unsubPct: p.stop.unsubPct };
        }
        patchCamp(world, c, ctx, { rollout: next });
        if (p.state === 'held') Cat.addFeed(world, { tick: ctx.tick, kind: 'campaign', entity: { kind: 'campaign', id: c.id }, tone: 'warn',
          text: c.name + ': stage one is holding at ' + next.pct + '%. ' + (p.result ? p.result.text : '') });
        if (p.state === 'released' && ctx.origin === 'sim') Cat.addFeed(world, { tick: ctx.tick, kind: 'campaign', entity: { kind: 'campaign', id: c.id }, tone: 'good',
          text: c.name + ': stage one held up, so the rest goes out. ' + (p.result ? p.result.text : '') });
      },
      inverse: function (world, p, ctx) {
        var c = camp(world, p.id);
        return c ? [{ type: 'campaign/setRollout', payload: { id: p.id, restore: c.rollout ? MC.util.clone(c.rollout) : null } }] : [];
      },
      describe: function (world, p) {
        var n = '“' + cname(world, p.id) + '”';
        if (p.restore !== undefined) return 'Restored the staged rollout on ' + n;
        if (p.state === 'released') return 'Released the rest of ' + n + ' to everyone';
        if (p.state === 'held') return 'Held ' + n + ' at stage one';
        if (p.off) return 'You turned off the staged rollout on ' + n;
        return 'You set ' + n + ' to start with ' + (p.ramp ? p.ramp.join('%, ') + '%, then everyone' : p.pct + '%') + ', reading after ' + p.hours + ' hours' + (p.stop ? ', stopping if more than ' + p.stop.unsubPct + '% unsubscribe' : '');
      }
    });
    if (Cat.UNDO_TABLE) {
      Cat.UNDO_TABLE['campaign/setRollout'] = ['setting', 'restores the previous rollout'];
      Cat.UNDO_TABLE['launch/requestReview'] = ['setting', 'takes it back from Legal'];
    }
  }
})();
