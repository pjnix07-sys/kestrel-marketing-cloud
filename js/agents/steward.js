/* Marketing Cloud - Data & Deliverability Steward agent (Agents v2, lane A2). Owns whether the data is fresh and trustworthy and whether
   email is landing: sync freshness and schema drift, duplicate identities, consent-ledger anomalies, bounce and complaint rates against
   0.1% / 0.3% / 2%, and the warm-up plan. It owns the email throttle proposal (moved here from the Fatigue Guard, behaviour unchanged) and
   never pauses sending on its own: a throttle is always a request. Pure functions of the world it is given; no state of its own. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};

  var ID = 'steward', ROLE = 'steward';

  function D() { return MC.deliverability; }
  function num(x) { return MC.fmt.num(Math.round(x)); }
  function plural(n, a, b) { return num(n) + ' ' + (n === 1 ? a : b); }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }

  /* ---------------- the agent: the throttle proposal ---------------- */
  function observe(world, ctx) {
    var d = D(), s = d ? d.state(world) : { signals: null, throttle: null, warmup: { on: false } };
    return { tick: ctx.tick, spamRate: s.signals && isNum(s.signals.spamRate) ? s.signals.spamRate : null, bounceRate: s.signals && isNum(s.signals.bounceRate) ? s.signals.bounceRate : null,
      avgDaily: d ? d.avgDaily(world) : 0, throttle: s.throttle ? s.throttle.dailyCap : null, warmup: !!(s.warmup && s.warmup.on) };
  }

  // The bounce-driven throttle: complaints are handled by MC.deliverability.proposeThrottle; bounces over the limit get the same remedy.
  function bounceThrottle(world, obs) {
    var d = D();
    if (!d || !isNum(obs.bounceRate) || obs.bounceRate < d.BOUNCE_LIMIT) return null;
    var cap = Math.max(100, Math.round(obs.avgDaily * 0.5));
    if (isNum(obs.throttle) && obs.throttle <= cap) return null;
    return { dailyCap: cap, avg: obs.avgDaily, avoided: Math.round(Math.max(0, obs.avgDaily - cap) * obs.bounceRate * 3 * 10) / 10,
      reason: 'Bounces are at ' + d.pct(obs.bounceRate) + ', above the ' + d.pct(d.BOUNCE_LIMIT) + ' limit. Sending ' + cap + ' emails a day, ' + (obs.avgDaily ? 'down from about ' + obs.avgDaily : 'to start') + ', while the list is cleaned protects your sending reputation.' };
  }

  function decide(obs, ctx) {
    var d = D(), world = ctx.world, proposals = [], trace = [];
    trace.push({ step: 'observe', text: d ? 'Checked the spam-complaint and bounce rates entered from your mailbox provider.' : 'Deliverability is not available.' });
    if (!d) return { proposals: [], insights: [], trace: trace };
    var t = d.proposeThrottle(world), why = 'complaints';
    if (!t) { t = bounceThrottle(world, obs); why = 'bounces'; }
    if (t) {
      var sg = d.state(world).signals;
      proposals.push({
        kind: 'throttle-email', risk: 'high', mustQueue: true, horizon: 72,
        target: { kind: 'workspace', id: 'deliverability' },
        title: 'Cap email at ' + num(t.dailyCap) + ' a day while ' + why + ' come down',
        rationale: t.reason,
        evidence: [{ label: why === 'complaints' ? 'Spam complaints' : 'Bounces', value: d.pct(why === 'complaints' ? sg.spamRate : sg.bounceRate) }, { label: 'Email a day lately', value: num(t.avg) },
          { label: 'Target', value: 'under ' + d.pct(why === 'complaints' ? d.TARGET : d.BOUNCE_LIMIT) }],
        impact: { metric: why + ' avoided', unit: '#', delta: t.avoided, lo: Math.round(t.avoided * 5) / 10, hi: Math.round(t.avoided * 15) / 10, horizonDays: 3 },
        actions: [{ type: 'deliverability/throttle', payload: { dailyCap: t.dailyCap, reason: t.reason } }],
        diff: [{ label: 'Daily email limit', before: obs.throttle ? num(obs.throttle) : 'None', after: num(t.dailyCap) }]
      });
      trace.push({ step: 'decide', text: (why === 'complaints' ? 'Spam complaints' : 'Bounces') + ' are over the line, so I drafted an email cap for you to review. I never pause sending myself.' });
    } else trace.push({ step: 'decide', text: 'Rates are inside the limits; nothing to change.' });
    /* P7B-W6: two records with one address are proposed for a merge (reversible: the customer page can split them) */
    var mp = MC.admin && MC.admin.mergeProposal ? MC.admin.mergeProposal(world) : null;
    if (mp) { proposals.push(mp); trace.push({ step: 'decide', text: 'Two customer records share an address, so I drafted a merge for you to review.' }); }
    return { proposals: proposals, insights: [], trace: trace };
  }

  MC.runtime.register({
    id: ID, name: 'Data & Deliverability Steward', short: 'Watches data freshness, consent records and whether email reaches the inbox; asks before slowing sends.', icon: 'steward', order: 10,
    cadence: { 'default': 12, min: 3, max: 48, phase: 9 },
    autonomy: { 'default': 'suggest', allowed: ['off', 'suggest', 'autopilot'] },
    autopilotMaxRisk: 'low',
    params: {},
    emits: ['deliverability/throttle', 'admin/merge'],   /* P7B-W6 */
    guardrails: ['consent'],
    notifyDefault: 'changes',
    materiality: { metric: 'complaints avoided', min: 0.2 },
    horizon: 72,
    observe: observe,
    decide: decide,
    risk: function () { return 'high'; }
  });

  /* ---------------- facts for the duties and skills ---------------- */
  // Sync freshness: real workspaces read MC.dict source states (what each source last delivered); the sample shows its worked example.
  function freshness(world) {
    var out = { mode: 'sample', rows: [], stale: [], drift: 0, unknown: 0 };
    if (world.meta && world.meta.real && MC.dict && MC.dict.ids && MC.dict.sourcesFor) {
      out.mode = 'real';
      var seen = {};
      MC.dict.ids().forEach(function (id) {
        MC.dict.sourcesFor(world, id).forEach(function (s) {
          if (seen[s.id]) return; seen[s.id] = true;
          out.rows.push({ label: s.label, status: s.status, text: s.text });
          if (s.status === 'stale') out.stale.push(s); else if (s.status === 'unknown') out.unknown++;
        });
      });
      return out;
    }
    var A = MC.autonomy;
    if (!A || !A.sampleConnections) return out;
    var dec = A.driftDecisions ? A.driftDecisions(world) : {};
    A.sampleConnections(world).forEach(function (c) {
      var h = A.health(c), dr = A.drift(c.id, c.baseline, c.current, dec);
      out.rows.push({ label: c.provider, status: h.tone, text: h.reason });
      if (h.tone === 'crit' || h.tone === 'warn') out.stale.push({ label: c.provider, text: h.reason });
      out.drift += dr.open.length;
    });
    return out;
  }
  // Two profiles with the same address key: only when the workspace holds address keys (connected workspaces do; the sample does not).
  function duplicates(world) {
    var P = world.profiles;
    if (!P || !P.emailKey) return null;
    var seen = Object.create(null), n = 0;
    for (var i = 0; i < P.n; i++) { var k = P.emailKey[i]; if (!k) continue; if (seen[k]) n++; else seen[k] = 1; }
    return n;
  }
  // People whose current consent flag disagrees with the newest ledger entry for that channel.
  function consentAnomalies(world) {
    var CS = MC.consent, P = world.profiles, log = (world.consent && world.consent.log) || [];
    if (!CS || !P || !log.length) return { n: 0, checked: 0, onFileOnly: null };
    var latest = Object.create(null), ids = Object.create(null), i, bad = 0, checked = 0;
    log.forEach(function (e) { latest[e.person + '|' + e.channel] = e; });
    for (i = 0; i < P.n; i++) ids[P.id[i]] = i;
    Object.keys(latest).sort().forEach(function (k) {
      var e = latest[k], idx = ids[e.person];
      if (idx === undefined) return;
      checked++;
      var st = CS.stateOf(world, idx, e.channel), want = e.state === 'cleared' ? 'none' : e.state;
      if (st !== want) bad++;
    });
    return { n: bad, checked: checked };
  }
  MC.stewardFacts = { freshness: freshness, duplicates: duplicates, consentAnomalies: consentAnomalies };

  /* ---------------- standing duties ---------------- */
  function duty(roleId, def) {
    var inner = def.check;   // a result may carry focus next to route; the board wants one route object
    def = { id: def.id, label: def.label, check: function (w) { var r = inner(w); if (r && r.focus && typeof r.route === 'string') r = { state: r.state, sentence: r.sentence, route: { route: r.route, focus: r.focus } }; return r; } };
    if (MC.team && typeof MC.team.duty === 'function') MC.team.duty(roleId, def);
    else { (MC._pendingDuties = MC._pendingDuties || []).push({ roleId: roleId, def: def }); }
  }
  function skill(roleId, def) {
    if (MC.ask && typeof MC.ask.skill === 'function') MC.ask.skill(roleId, def);
    else { (MC._pendingSkills = MC._pendingSkills || []).push({ roleId: roleId, skill: def }); }
  }

  duty(ROLE, { id: 'freshness', label: 'Data freshness', check: function (world) {
    var f = freshness(world), sample = f.mode === 'sample' ? ' (sample sources)' : '';
    if (!f.rows.length) return { state: 'not set up', sentence: 'No data source is connected yet.', route: 'data', focus: { tab: 'sources' } };
    if (f.stale.length) return { state: f.mode === 'sample' ? 'watch' : 'needs you', sentence: f.stale[0].label + ': ' + (f.stale[0].text || 'out of date') + (f.stale.length > 1 ? ' ' + plural(f.stale.length - 1, 'other source needs', 'other sources need') + ' attention too.' : '') + (sample ? ' Sample sources.' : ''), route: 'data', focus: { tab: 'sources' } };
    if (f.drift) return { state: 'watch', sentence: plural(f.drift, 'field changed', 'fields changed') + ' at the source and still need a decision' + sample + '.', route: 'data', focus: { tab: 'sources' } };
    return { state: 'ok', sentence: f.unknown ? 'No source is late; ' + plural(f.unknown, 'source has', 'sources have') + ' not been checked yet.' : 'Every source synced on schedule' + sample + '.', route: 'data', focus: { tab: 'sources' } };
  } });
  /* P8-D: the Steward watches the health of what the Data Architect builds: source status, volume, the reject queue, retention and consent coverage. */
  duty(ROLE, { id: 'sources', label: 'Source status', check: function (world) {
    var d = MC.datamodel;
    if (!d) return { state: 'not set up', sentence: 'The data area is not available.', route: 'data', focus: { tab: 'sources' } };
    var src = d.sources(world), bad = src.filter(function (x) { return x.status === 'Broken'; }), late = src.filter(function (x) { return x.status === 'Delayed'; }), tag = world.meta && world.meta.real ? '' : ' (sample sources)';
    if (bad.length) return { state: world.meta && world.meta.real ? 'needs you' : 'watch', sentence: bad[0].name + ' is broken: ' + bad[0].reason + (src.length > 1 && bad.length > 1 ? ' ' + plural(bad.length - 1, 'other source is', 'other sources are') + ' broken too.' : '') + tag, route: 'data', focus: { tab: 'sources' } };
    if (late.length) return { state: 'watch', sentence: late[0].name + ' is delayed: ' + late[0].reason + tag, route: 'data', focus: { tab: 'sources' } };
    return { state: 'ok', sentence: plural(src.length, 'source') + ' connected and on schedule' + tag + '.', route: 'data', focus: { tab: 'sources' } };
  } });
  duty(ROLE, { id: 'volume', label: 'Volume anomalies', check: function (world) {
    var d = MC.datamodel, v = d ? d.volume(world) : null;
    if (!v || !v.orders || !v.orders.enough) return { state: 'ok', sentence: 'Not enough data yet to judge volume: I need about 8 days of orders.', route: 'data', focus: { tab: 'quality' } };
    return { state: v.orders.anomaly ? 'watch' : 'ok', sentence: v.orders.verdict, route: 'data', focus: { tab: 'quality' } };
  } });
  duty(ROLE, { id: 'rejects', label: 'Reject queue', check: function (world) {
    var d = MC.datamodel, r = d ? d.rejects(world) : null;
    if (!r) return { state: 'not set up', sentence: 'The data area is not available.', route: 'data', focus: { tab: 'quality' } };
    var open = r.quarantined.filter(function (x) { return x.state === 'open'; }).length + r.errors.filter(function (x) { return x.state === 'open'; }).length;
    return open ? { state: 'watch', sentence: plural(open, 'row or failure is', 'rows or failures are') + ' waiting in the reject queue.', route: 'data', focus: { tab: 'quality' } } : { state: 'ok', sentence: 'The reject queue is empty.', route: 'data', focus: { tab: 'quality' } };
  } });
  duty(ROLE, { id: 'retention', label: 'Retention and consent coverage', check: function (world) {
    var d = MC.datamodel, g = d ? d.governance(world) : null;
    if (!g) return { state: 'not set up', sentence: 'The data area is not available.', route: 'data', focus: { tab: 'governance' } };
    var rt = Object.keys(g.retention || {}).length;
    if (g.noPurpose.length) return { state: 'watch', sentence: plural(g.noPurpose.length, 'Personal field has', 'Personal fields have') + ' no purpose, so consent cannot be checked for ' + (g.noPurpose.length === 1 ? 'it' : 'them') + '.', route: 'data', focus: { tab: 'governance' } };
    return { state: 'ok', sentence: rt ? 'Retention is set for ' + plural(rt, 'kind of record') + '; every Personal field has a purpose.' : 'No retention limit is set; every Personal field has a purpose.', route: 'data', focus: { tab: 'governance' } };
  } });
  duty(ROLE, { id: 'duplicates', label: 'Duplicate people', check: function (world) {
    var n = duplicates(world);
    if (n === null) return { state: 'ok', sentence: 'Not enough data yet: duplicates are checked once customers come in with email addresses.', route: 'data', focus: { tab: 'identity' } };
    return n ? { state: 'watch', sentence: plural(n, 'person appears', 'people appear') + ' more than once with the same address.', route: 'data', focus: { tab: 'identity' } }
      : { state: 'ok', sentence: 'No duplicate addresses found.', route: 'data', focus: { tab: 'identity' } };
  } });
  duty(ROLE, { id: 'consent', label: 'Consent records', check: function (world) {
    var a = consentAnomalies(world), cov = MC.consent && MC.consent.coverage ? MC.consent.coverage(world) : null;
    if (a.n) return { state: 'needs you', sentence: plural(a.n, 'person has', 'people have') + ' a consent flag that disagrees with their latest ledger entry.', route: 'settings', focus: { section: 'compliance' } };
    var onFile = cov && cov.email ? cov.email.onFileOnly : null;
    return { state: 'ok', sentence: a.checked ? 'The consent ledger and the customer flags agree for ' + plural(a.checked, 'recorded choice', 'recorded choices') + '.' : 'No consent changes recorded yet' + (onFile ? '; ' + num(onFile) + ' email contacts rest on the customer list’s flag.' : '.'), route: 'settings', focus: { section: 'compliance' } };
  } });
  duty(ROLE, { id: 'rates', label: 'Bounces and complaints', check: function (world) {
    var d = D();
    if (!d) return { state: 'not set up', sentence: 'Deliverability is not available.', route: 'settings', focus: { section: 'deliverability' } };
    var s = d.state(world), sg = s.signals, link = { route: 'settings', focus: { section: 'deliverability' } };
    function r(o) { o.route = link.route; o.focus = link.focus; return o; }
    if (!sg || !isNum(sg.spamRate)) return r({ state: 'not set up', sentence: 'No complaint rate entered yet. Enter it from Google Postmaster Tools or your sending provider so I can warn you early.' });
    if (sg.spamRate >= d.LIMIT) return r({ state: 'needs you', sentence: 'Spam complaints are ' + d.pct(sg.spamRate) + ', past the ' + d.pct(d.LIMIT) + ' limit. Slow email down.' });
    if (sg.spamRate >= d.TARGET) return r({ state: 'watch', sentence: 'Spam complaints are ' + d.pct(sg.spamRate) + ', above the ' + d.pct(d.TARGET) + ' target.' });
    if (isNum(sg.bounceRate) && sg.bounceRate >= d.BOUNCE_LIMIT) return r({ state: 'watch', sentence: 'Bounces are ' + d.pct(sg.bounceRate) + ', above the ' + d.pct(d.BOUNCE_LIMIT) + ' limit.' });
    return r({ state: 'ok', sentence: 'Complaints are ' + d.pct(sg.spamRate) + ', under the ' + d.pct(d.TARGET) + ' target' + (isNum(sg.bounceRate) ? '; bounces are ' + d.pct(sg.bounceRate) + '.' : '.') });
  } });
  duty(ROLE, { id: 'warmup', label: 'Warm-up and caps', check: function (world) {
    var d = D();
    if (!d) return { state: 'not set up', sentence: 'Deliverability is not available.', route: 'settings', focus: { section: 'deliverability' } };
    var s = d.state(world), cap = d.capToday(world, Math.floor(world.meta.tick / 24)), link = { route: 'settings', focus: { section: 'deliverability' } };
    if (s.warmup && s.warmup.on) return { state: 'ok', sentence: 'Warming up: ' + (cap === null ? 'no limit today' : num(cap) + ' emails allowed today') + ', growing about 40% a day.', route: link.route, focus: link.focus };
    if (s.throttle && isNum(s.throttle.dailyCap)) return { state: 'watch', sentence: 'Email is capped at ' + num(s.throttle.dailyCap) + ' a day' + (s.throttle.reason ? '. ' + s.throttle.reason : '.'), route: link.route, focus: link.focus };
    return { state: 'ok', sentence: 'No warm-up or cap is needed right now.', route: link.route, focus: link.focus };
  } });

  /* ---------------- on request ---------------- */
  skill(ROLE, { id: 'data-fresh', label: 'Is our data fresh?',
    match: function (text) { var t = String(text || '').toLowerCase(); return /\b(fresh|stale|up to date|out of date|sync|synced|schema|drift)\b/.test(t) && /\b(data|source|sync|fields?|connection)\b/.test(t) ? 0.85 : (/\bis (our|the) data\b/.test(t) ? 0.8 : 0); },
    run: function (world) {
      var f = freshness(world);
      if (!f.rows.length) return { kind: 'answer', text: 'No data source is connected yet, so there is nothing to be fresh or stale.', evidence: [{ label: 'Connect a source', route: 'settings' }] };
      var lines = f.rows.map(function (r) { return r.label + ': ' + (r.text || r.status); });
      var head = f.stale.length ? plural(f.stale.length, 'source needs', 'sources need') + ' attention.' : 'Every source is on schedule.';
      if (f.drift) head += ' ' + plural(f.drift, 'field has', 'fields have') + ' changed and is waiting for a decision.';
      return { kind: 'answer', text: head + ' ' + lines.join(' ') + (f.mode === 'sample' ? ' These are the sample workspace’s example sources.' : ''), evidence: [{ label: 'Sources and sync health', route: 'data', focus: { tab: 'sources' } }] };
    } });
  skill(ROLE, { id: 'bounces-up', label: 'Why are bounces up?',
    match: function (text) { var t = String(text || '').toLowerCase(); return /\b(bounce|bounces|bouncing|complaint|complaints|spam|deliverab)/.test(t) && /\b(why|up|rising|high|jump|increase|worse)\b/.test(t) ? 0.9 : (/\bbounce|complaint|deliverab/.test(t) ? 0.5 : 0); },
    run: function (world) {
      var d = D(), s = d.state(world), sg = s.signals;
      if (!sg || (!isNum(sg.bounceRate) && !isNum(sg.spamRate))) return { kind: 'answer', text: 'Not enough data yet: no bounce or complaint rate has been entered. Enter them from your sending provider and I can look for the cause.', evidence: [{ label: 'Enter the rates', route: 'settings' }] };
      var v = d.verdict(world, null), bits = [];
      if (isNum(sg.bounceRate)) bits.push('Bounces are ' + d.pct(sg.bounceRate) + (sg.bounceRate >= d.BOUNCE_LIMIT ? ', over the ' + d.pct(d.BOUNCE_LIMIT) + ' limit' : ', inside the ' + d.pct(d.BOUNCE_LIMIT) + ' limit') + '.');
      if (isNum(sg.spamRate)) bits.push('Complaints are ' + d.pct(sg.spamRate) + ' (target under ' + d.pct(d.TARGET) + ').');
      var avg = d.avgDaily(world), days = d.dailyEmail(world, 7), up = days.length >= 2 && days[days.length - 1].sent > days[0].sent * 1.5;
      if (up) bits.push('Daily email volume rose from ' + num(days[0].sent) + ' to ' + num(days[days.length - 1].sent) + ' this week, and fast growth often raises bounces.');
      else bits.push('Email volume has been steady at about ' + num(avg) + ' a day.');
      var dup = duplicates(world);
      if (dup) bits.push(plural(dup, 'duplicate address', 'duplicate addresses') + ' in the customer list could be adding bounces.');
      bits.push('Entered by ' + (sg.source === 'postmaster' ? 'Google Postmaster Tools' : sg.source === 'provider' ? 'your sending provider' : 'hand') + ' at ' + MC.fmt.stamp(sg.asOf) + '. ' + v.next);
      return { kind: 'answer', text: bits.join(' '), evidence: [{ label: 'Deliverability', route: 'settings' }] };
    } });
})();
