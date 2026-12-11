/* Marketing Cloud - MC.data: the synthetic Fernway Outfitters sample world (sample data only).
   Taxonomy, journey templates, 6,000 profiles with a hidden latent truth, 60 days of aggregate history
   (organic orders and the completed Fall Trail Running Sale), model fit and scores, nine seeded
   segments, six seeded campaigns with generated variants, and agent entities. Pure function of the
   seed: every draw comes from an MC.rng fork keyed by a stable string. No clock, no Math.random. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var D = MC.data = MC.data || {};

  /* ---------------- taxonomy (§10.10) ---------------- */
  D.NEVER = -9999;
  D.CATEGORIES = [
    { id: 'hike', label: 'Hiking' }, { id: 'camp', label: 'Camping' }, { id: 'climb', label: 'Climbing' },
    { id: 'run', label: 'Trail running' }, { id: 'apparel', label: 'Apparel' }
  ];
  D.TIERS = [
    { id: 'base', label: 'Base', code: 0 }, { id: 'trailhead', label: 'Trailhead', code: 1 },
    { id: 'summit', label: 'Summit', code: 2 }, { id: 'peak', label: 'Peak', code: 3 }
  ];
  D.REGIONS = [
    { id: 'pnw', label: 'Pacific Northwest', states: ['WA', 'OR', 'ID'] },
    { id: 'west', label: 'West', states: ['CA', 'NV', 'AZ', 'UT'] },
    { id: 'mountain', label: 'Mountain', states: ['CO', 'MT', 'WY', 'NM'] },
    { id: 'midwest', label: 'Midwest', states: ['IL', 'MN', 'MI', 'WI', 'OH'] },
    { id: 'south', label: 'South', states: ['TX', 'GA', 'NC', 'TN', 'FL'] },
    { id: 'northeast', label: 'Northeast', states: ['NY', 'MA', 'VT', 'PA', 'ME'] }
  ];
  D.STATES = [];
  D.REGIONS.forEach(function (r) { r.states.forEach(function (s) { D.STATES.push(s); }); });
  D.CHANNELS = ['email', 'sms', 'push', 'social', 'web'];
  // Channels that are planned but not connected yet (docs/GAPS-PLAN.md Phase 4, lane C). They never enter the simulator or MC.CH:
  // planning shows them as "connect to use" and Settings → Connections lists them as coming next. MC.links.channels reads this list.
  D.CHANNELS_NEXT = [
    { id: 'search', label: 'Search ads', kind: 'Ads', brings: 'Spend, clicks and conversions by keyword and campaign, so agents can move budget between search and your other channels.' },
    { id: 'display', label: 'Display ads', kind: 'Ads', brings: 'Spend, reach and results by placement, so agents can judge display against email, SMS and social.' },
    { id: 'inapp', label: 'In-app messages', kind: 'Messages', brings: 'Messages shown inside your app, with views and taps, for people who are in the app right now.' },
    { id: 'directmail', label: 'Direct mail', kind: 'Print', brings: 'Postcards and catalogues to chosen audiences, with a code or link to see who responded.' }
  ];
  // Each category's first product is its "top product".
  D.PRODUCTS = [
    { id: 'p-trail-boot', name: 'Ridgeline Trail Boot', cat: 'hike', price: 159, margin: 0.46 },
    { id: 'p-day-pack', name: 'Switchback 28L Daypack', cat: 'hike', price: 119, margin: 0.5 },
    { id: 'p-trek-poles', name: 'Talus Carbon Trekking Poles', cat: 'hike', price: 99, margin: 0.52 },
    { id: 'p-water-filter', name: 'Creekside Water Filter', cat: 'hike', price: 45, margin: 0.55 },
    { id: 'p-hike-socks', name: 'Merino Hiking Socks 3-Pack', cat: 'hike', price: 36, margin: 0.6 },
    { id: 'p-camp-stove', name: 'Basecamp Two-Burner Stove', cat: 'camp', price: 89, margin: 0.42 },
    { id: 'p-tent-3p', name: 'Hollow Pine 3P Tent', cat: 'camp', price: 349, margin: 0.38 },
    { id: 'p-sleep-bag', name: 'Ember 20° Sleeping Bag', cat: 'camp', price: 219, margin: 0.44 },
    { id: 'p-camp-chair', name: 'Fireside Camp Chair', cat: 'camp', price: 69, margin: 0.5 },
    { id: 'p-lantern', name: 'Glowworm Camp Lantern', cat: 'camp', price: 39, margin: 0.56 },
    { id: 'p-harness', name: 'Granite Line Harness', cat: 'climb', price: 79, margin: 0.45 },
    { id: 'p-climb-shoe', name: 'Edgework Climbing Shoe', cat: 'climb', price: 149, margin: 0.43 },
    { id: 'p-rope', name: 'Dyno 9.8 Rope 60m', cat: 'climb', price: 229, margin: 0.36 },
    { id: 'p-chalk-bag', name: 'Crux Chalk Bag', cat: 'climb', price: 25, margin: 0.62 },
    { id: 'p-trail-shoe', name: 'Fernway Trail Runner', cat: 'run', price: 139, margin: 0.44 },
    { id: 'p-run-vest', name: 'Ridge Run Hydration Vest', cat: 'run', price: 109, margin: 0.48 },
    { id: 'p-wind-shell', name: 'Featherlight Wind Shell', cat: 'run', price: 99, margin: 0.5 },
    { id: 'p-headlamp', name: 'Nightline Headlamp', cat: 'run', price: 49, margin: 0.55 },
    { id: 'p-run-tights', name: 'Switchback Running Tights', cat: 'run', price: 79, margin: 0.52 },
    { id: 'p-insulated-jacket', name: 'Summit Insulated Jacket', cat: 'apparel', price: 189, margin: 0.47 },
    { id: 'p-grid-fleece', name: 'Alder Grid Fleece', cat: 'apparel', price: 89, margin: 0.5 },
    { id: 'p-base-layer', name: 'Merino Base Layer Crew', cat: 'apparel', price: 75, margin: 0.52 },
    { id: 'p-rain-shell', name: 'Stormline Rain Shell', cat: 'apparel', price: 169, margin: 0.45 },
    { id: 'p-beanie', name: 'Trailhead Beanie', cat: 'apparel', price: 29, margin: 0.6 }
  ];

  /* ---------------- journey templates (§10.7) ---------------- */
  var CH_LABEL = { email: 'Email', sms: 'SMS', push: 'Push' };
  function entry(next) { return { id: 's1', type: 'entry', label: 'Audience enters', next: next }; }
  function send(id, ch, label, next) { return { id: id, type: 'send', label: label || ('Send ' + CH_LABEL[ch].toLowerCase().replace('sms', 'SMS')), channel: ch, next: next }; }
  function wait(id, h, next) { return { id: id, type: 'wait', label: 'Wait ' + (h % 24 === 0 ? (h / 24) + (h === 24 ? ' day' : ' days') : h + ' hours'), waitH: h, next: next }; }
  function decide(id, kind, label, yes, no) { return { id: id, type: 'decide', label: label, rule: { kind: kind }, yes: yes, no: no }; }
  function exit(id) { return { id: id, type: 'exit', label: 'Exit' }; }

  // journeyTemplate(goalType, channels) -> Step[] (ids s1…; spliced steps keep the other ids stable)
  D.journeyTemplate = function (goalType, channels) {
    var chs = Array.isArray(channels) ? channels : [];
    var owned = ['email', 'sms', 'push'].filter(function (c) { return chs.indexOf(c) >= 0; });
    if (!owned.length) return [entry('s2'), exit('s2')];
    function has(c) { return owned.indexOf(c) >= 0; }
    var P = has('email') ? 'email' : owned[0];
    var PL = CH_LABEL[P] === 'SMS' ? 'SMS' : CH_LABEL[P].toLowerCase();
    if (goalType === 'reactivation') {
      var nudge = has('sms') ? 'sms' : (has('push') ? 'push' : null);
      var s = [entry('s2'), send('s2', P, 'Welcome-back ' + PL), wait('s3', 72, 's4'),
        decide('s4', 'opened', 'Opened?', 's5', nudge ? 's7' : 's8'), wait('s5', 24, 's6'),
        send('s6', P, 'Offer reminder ' + PL, 's8')];
      if (nudge) s.push(send('s7', nudge, null, 's8'));
      s.push(wait('s8', 96, 's9'), decide('s9', 'purchased', 'Purchased?', 's11', 's10'),
        send('s10', P, 'Last chance ' + PL, 's11'), exit('s11'));
      s[1].next = 's3';
      return s;
    }
    if (goalType === 'engagement') {
      var e = [entry('s2'), send('s2', P, null, 's3'), wait('s3', 72, 's4'),
        decide('s4', 'clicked', 'Clicked?', 's6', has('push') ? 's5' : 's6')];
      if (has('push')) e.push(send('s5', 'push', null, 's6'));
      e.push(exit('s6'));
      return e;
    }
    // revenue, launch, conversions (and anything unknown)
    var follow = has('sms') ? 'sms' : P;
    var r = [entry('s2'), send('s2', P, null, 's3'), wait('s3', 48, 's4'),
      decide('s4', 'opened', 'Opened?', has('push') ? 's5' : 's7', 's6')];
    if (has('push')) r.push(send('s5', 'push', null, 's7'));
    r.push(send('s6', follow, follow === P ? 'Second ' + PL : null, 's7'), wait('s7', 72, 's8'),
      decide('s8', 'purchased', 'Purchased?', 's10', 's9'), send('s9', P, 'Last call ' + PL, 's10'), exit('s10'));
    return r;
  };

  /* ---------------- generation constants (≈, tuned to the §5.3 calibration targets) ---------------- */
  var N_PROFILES = 6000, DAY0 = -60;
  var FIRST = ['Maya', 'Liam', 'Ava', 'Noah', 'Sofia', 'Ethan', 'Isla', 'Mateo', 'Chloe', 'Owen', 'Priya', 'Lucas', 'Zoe',
    'Elijah', 'Nora', 'Caleb', 'Aria', 'Jonah', 'Leah', 'Miles', 'Hana', 'Diego', 'Ruby', 'Theo', 'Amara', 'Felix', 'Iris',
    'Ravi', 'Juniper', 'Wes', 'Elena', 'Kai', 'Tessa', 'Arjun', 'Willa', 'Rowan', 'Mei', 'Silas', 'Nina', 'Ezra', 'Lena',
    'Marcus', 'Quinn', 'Jada', 'Hugo', 'Clara', 'Sam', 'Ines', 'Dev', 'Paige', 'Omar', 'Greta', 'Tomas', 'Ivy', 'Reid',
    'Naomi', 'Cole', 'Yara', 'Finn', 'Lucia', 'Emmett', 'Sana', 'Jasper', 'Maren', 'Andre', 'Lila', 'Grant', 'Esme'];
  var INITIALS = 'ABCDEFGHJKLMNOPRSTVWY';
  var REGION_W = [0.2, 0.22, 0.14, 0.16, 0.13, 0.15];
  var CAT_W = [                    // hike, camp, climb, run, apparel by region
    [0.28, 0.18, 0.12, 0.15, 0.27], [0.22, 0.2, 0.14, 0.26, 0.18], [0.26, 0.2, 0.2, 0.14, 0.2],
    [0.18, 0.28, 0.08, 0.16, 0.3], [0.2, 0.32, 0.08, 0.22, 0.18], [0.22, 0.18, 0.1, 0.18, 0.32]];
  var CONSENT_P = { email: 0.9, sms: 0.34, push: 0.44, ads: 0.72 };
  var UNSUB_P = [0.03, 0.04, 0.03];
  var LIFETIME_RATE = [1.0, 0.25, 0.5];            // sends per week per owned channel (last 2 years)
  var OPEN_A = [-1.25, null, -2.1], CLICK_B = [-2.0, -2.6, -2.3];
  var ORG = { base: -5.9, p0: 0.9, aff: 0.6, rec: -0.004 };
  var TIER_SPEND = [250, 700, 1500];               // Trailhead, Summit, Peak thresholds (lifetime $)

  function sig(x) { return 1 / (1 + Math.exp(-x)); }
  function U() { return MC.util; }
  function pad5(i) { var s = String(i); while (s.length < 5) s = '0' + s; return 'P-' + s; }
  function newFact() { return new Float64Array(10); }
  function catIndex(id) { for (var k = 0; k < D.CATEGORIES.length; k++) if (D.CATEGORIES[k].id === id) return k; return 0; }
  function topPrices() {
    var out = [];
    D.CATEGORIES.forEach(function (c) { for (var j = 0; j < D.PRODUCTS.length; j++) if (D.PRODUCTS[j].cat === c.id) { out.push(D.PRODUCTS[j].price); return; } });
    return out;
  }
  function productById(id) { for (var j = 0; j < D.PRODUCTS.length; j++) if (D.PRODUCTS[j].id === id) return D.PRODUCTS[j]; return null; }
  function season(d) {
    if (MC.sim && typeof MC.sim.season === 'function') return MC.sim.season(d);
    var dw = MC.time.dowOfDay(d), x = d - 20;
    return 1 + 0.08 * (dw === 0 || dw === 6 ? 1 : 0) + 0.55 * Math.exp(-(x * x) / 6);
  }

  /* ---------------- phase 1: profiles + latent truth ---------------- */
  function makeProfiles(world, seed) {
    var n = N_PROFILES, rng = MC.rng.fork(seed, 'data', 'profiles');
    var P = {
      n: n, id: new Array(n), name: new Array(n), state: new Uint8Array(n), region: new Uint8Array(n), age: new Uint8Array(n),
      tenure: new Int16Array(n), tier: new Uint8Array(n), cat: new Uint8Array(n), aff: new Float32Array(n * 5),
      orders: new Uint16Array(n), spend: new Float32Array(n), aov: new Float32Array(n), lastOrder: new Int16Array(n),
      visits30: new Uint8Array(n), consent: new Uint8Array(n), unsub: new Uint8Array(n), fatigue: new Float32Array(n),
      sent7: new Uint8Array(n * 21), supUntil: new Int32Array(n * 3), eng: new Uint16Array(n * 9), openHr: new Uint8Array(n * 24),
      touchC: new Int16Array(n * 8), touchCh: new Uint8Array(n * 8), touchT: new Int32Array(n * 8), tPtr: new Uint8Array(n),
      prop: new Float32Array(n), churn: new Float32Array(n), ltv: new Float32Array(n), bestCh: new Uint8Array(n), bestHr: new Uint8Array(n)
    };
    P.touchC.fill(-1);
    var L = { p0: new Float32Array(n), eng: new Float32Array(n), cf: new Float32Array(n * 5), ph: new Uint8Array(n), priceSens: new Float32Array(n) };
    var stateBase = [], acc = 0;
    D.REGIONS.forEach(function (r) { stateBase.push(acc); acc += r.states.length; });
    var CF_MU = [0, -0.1, -0.2, 0, -0.2], BIT = [1, 2, 4], prices = topPrices();
    var base = new Float64Array(n);            // organic hazard logit without recency (kept for history)
    for (var i = 0; i < n; i++) {
      P.id[i] = pad5(i);
      P.name[i] = FIRST[rng.int(FIRST.length)] + ' ' + INITIALS.charAt(rng.int(INITIALS.length)) + '.';
      var r = rng.weighted(REGION_W); if (r < 0) r = 0;
      P.region[i] = r;
      P.state[i] = stateBase[r] + rng.int(D.REGIONS[r].states.length);
      P.age[i] = Math.max(18, Math.min(79, Math.round(rng.normal(39, 12))));
      P.tenure[i] = rng.float() < 0.09 ? rng.int(90) : Math.min(3000, 90 + Math.floor(-Math.log(rng.open()) * 600));
      // affinities: low base, one strong top category, sometimes a secondary interest
      var top = rng.weighted(CAT_W[r]); if (top < 0) top = 0;
      var k, ab = i * 5, topA = rng.range(0.45, 0.95);
      for (k = 0; k < 5; k++) P.aff[ab + k] = rng.range(0.02, 0.22);
      P.aff[ab + top] = topA;
      if (rng.float() < 0.55) {
        var sec = (top + 1 + rng.int(4)) % 5;
        P.aff[ab + sec] = Math.min(topA - 0.05, rng.range(0.3, 0.65));
      }
      P.cat[i] = top;
      // latent truth (hidden from agents and views)
      L.p0[i] = rng.normal(0, 1);
      L.eng[i] = rng.normal(0, 0.8);
      var u = rng.float(), ph = u < 0.6 ? rng.normal(19.5, 1.6) : (u < 0.85 ? rng.normal(7.5, 1.2) : rng.normal(12.5, 1.5));
      L.ph[i] = ((Math.round(ph) % 24) + 24) % 24;
      L.priceSens[i] = rng.float();
      for (k = 0; k < 5; k++) L.cf[i * 5 + k] = Math.exp(rng.normal(CF_MU[k], 0.35));
      // consent and historic unsubscribes
      var c = 0;
      if (rng.float() < CONSENT_P.email) c |= 1;
      if (rng.float() < CONSENT_P.sms + (L.p0[i] > 0 ? 0.06 : -0.06)) c |= 2;
      if (rng.float() < CONSENT_P.push + (L.eng[i] > 0 ? 0.06 : -0.06)) c |= 4;
      if (rng.float() < CONSENT_P.ads) c |= 8;
      P.consent[i] = c;
      for (k = 0; k < 3; k++) if ((c & BIT[k]) && rng.float() < UNSUB_P[k]) P.unsub[i] |= BIT[k];
      // lifetime engagement counters (last two years of Fernway newsletters and alerts)
      var weeks = Math.min(104, P.tenure[i] / 7), maxAff = topA, opensAll = 0;
      for (k = 0; k < 3; k++) {
        if (!(c & BIT[k])) continue;
        var sent = rng.poisson(weeks * LIFETIME_RATE[k] * ((P.unsub[i] & BIT[k]) ? 0.5 : 1));
        var pO = k === 1 ? 0.92 : sig(OPEN_A[k] + 1.4 * L.eng[i]);
        var opens = rng.binomial(sent, pO);
        var pC = sig(CLICK_B[k] - 0.3 + 0.6 * Math.log(5 * (0.5 * maxAff + 0.1)) + 0.4 * Math.log(L.cf[i * 5 + k]));
        var clicks = rng.binomial(opens, pC);
        P.eng[i * 9 + k * 3] = Math.min(65535, sent);
        P.eng[i * 9 + k * 3 + 1] = Math.min(65535, opens);
        P.eng[i * 9 + k * 3 + 2] = Math.min(65535, clicks);
        if (k !== 1) opensAll += opens;
      }
      // open-hour histogram centred on the preferred hour
      var draws = Math.min(opensAll, 24);
      for (k = 0; k < draws; k++) {
        var hh = rng.float() < 0.2 ? rng.int(24) : ((Math.round(L.ph[i] + rng.normal(0, 1.8)) % 24) + 24) % 24;
        if (P.openHr[i * 24 + hh] < 255) P.openHr[i * 24 + hh]++;
      }
      P.visits30[i] = Math.min(255, rng.poisson(30 * (0.05 + 0.15 * sig(L.eng[i]))));
      P.fatigue[i] = (c & 1) ? Math.round(rng.range(0, 1.2) * 100) / 100 : 0;
      // purchase history before day -60
      base[i] = ORG.base + ORG.p0 * L.p0[i] + ORG.aff * maxAff;
      var yearly = 365 * sig(base[i] + ORG.rec * 120);
      var price = prices[top];
      P.lastOrder[i] = D.NEVER;
      if (P.tenure[i] > 60) {
        var years = Math.min(5, (P.tenure[i] - 60) / 365);
        var ord = rng.poisson(yearly * years);
        if (ord > 0) {
          var gap = Math.floor(-Math.log(rng.open()) * 365 / Math.max(0.25, yearly));
          P.lastOrder[i] = -61 - Math.min(gap, Math.max(0, P.tenure[i] - 61), 900);
          P.orders[i] = Math.min(65535, ord);
          P.spend[i] = ord * price * rng.lognormal(0.06, 0.35 / Math.sqrt(ord));
          P.aov[i] = P.spend[i] / ord;
        }
      }
    }
    world.profiles = P;
    world.latent.profiles = L;
    world._gen = { base: base, prices: prices };
  }

  /* ---------------- phase 2: 60 days of aggregate history ---------------- */
  function bookOrder(P, i, rev, d) {
    var prev = P.lastOrder[i];
    var react = (prev === D.NEVER || prev <= d - 120) ? 1 : 0;
    if (prev === D.NEVER || d > prev) P.lastOrder[i] = d;
    if (P.orders[i] < 65535) P.orders[i] += 1;
    P.spend[i] += rev;
    P.aov[i] = P.spend[i] / P.orders[i];
    return react;
  }
  function campDay(e, cid) {
    var cd = e.c[cid];
    if (!cd) { cd = { tot: newFact(), trt: {}, ctl: {}, ch: {}, v: {}, attrLast: {}, attrLin: {}, steps: {} }; e.c[cid] = cd; }
    return cd;
  }
  function fact(o, k) { var f = o[k]; if (!f) { f = newFact(); o[k] = f; } return f; }
  function addTo(list, k, v) { for (var j = 0; j < list.length; j++) list[j][k] += v; }

  // Weighted pick over a cumulative table.
  function pickCum(cum, total, u) {
    var x = u * total, lo = 0, hi = cum.length - 1;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (cum[mid] > x) hi = mid; else lo = mid + 1; }
    return lo;
  }

  // The completed Fall Trail Running Sale (c-trs): days -40..-20, email + social ads, B beats A.
  var TRS = { id: 'c-trs', start: -40, end: -19, emailBudget: 500, socialBudget: 3500, price: 139, discount: 0.15,
    alloc: [0.5, 0.3, 0.2], clickMul: [1.0, 1.32, 0.88], pOpen: 0.23, pClick: 0.105, pConv: 0.075, socialSplit: [0.45, 0.55] };

  function trsSetup(world, seed, members) {
    var P = world.profiles, F = MC.F, days = world.metrics.days, n = P.n;
    var E = { step: new Int16Array(n), due: new Int32Array(n), ctl: new Uint8Array(n), flags: new Uint8Array(n),
      rev: new Float32Array(n), all: new Float32Array(n), order: new Int32Array(0), entered: 0, exited: 0 };
    E.step.fill(-1);
    var emailable = [], adsW = [], adsIdx = [], fnv = U().fnv1a, i;
    for (var m = 0; m < members.length; m++) {
      i = members[m];
      E.step[i] = -2; E.ctl[i] = (fnv(P.id[i] + '|' + TRS.id) % 100) < 10 ? 1 : 0;
      if ((P.consent[i] & 1) && !(P.unsub[i] & 1) && (fnv(P.id[i] + '|uh') % 100) >= 5) emailable.push(i);
      if ((P.consent[i] & 8) && !E.ctl[i]) { adsIdx.push(i); adsW.push(Math.exp(world.latent.profiles.p0[i])); }
    }
    E.entered = E.exited = members.length;
    var adsCum = new Float64Array(adsIdx.length), adsTot = 0;
    for (var a = 0; a < adsIdx.length; a++) { adsTot += adsW[a]; adsCum[a] = adsTot; }
    var c = world.campaigns.byId[TRS.id];
    var curve = (MC.sim && typeof MC.sim.curvesFor === 'function') ? MC.sim.curvesFor(world, c)[TRS.id + '|social'] : null;
    var nDays = TRS.end - TRS.start, quota = Math.floor(TRS.emailBudget / nDays / 0.03);
    var N = emailable.length, pending = 0, buyers = 0, opened = 0;
    var waves = {}; waves[TRS.start] = ['s2', N];
    var vids = ['v-trs-email-a', 'v-trs-email-b', 'v-trs-email-c'], svids = ['v-trs-social-a', 'v-trs-social-b'];
    var queue = [];
    world.enroll[TRS.id] = E;
    // Returns the per-day step; makeHistory calls it inside the organic day loop so order dates stay monotonic.
    return function (d) {
      if (d < TRS.start || d >= TRS.end) return;
      var rng = MC.rng.fork(seed, 'data', 'trs', d), e = days[d - DAY0], cd = campDay(e, TRS.id);
      // journey waves: day 0 first email, +2 days second email for non-openers, +5 days last call
      if (waves[d]) queue.push({ step: waves[d][0], left: waves[d][1] });
      var cap = quota, sentToday = 0;
      while (queue.length && cap > 0) {
        var q = queue[0], k = Math.min(q.left, cap);
        q.left -= k; cap -= k; sentToday += k;
        cd.steps[q.step] = cd.steps[q.step] || [0, 0, 0];
        cd.steps[q.step][0] += k;
        if (q.left <= 0) queue.shift();
      }
      if (sentToday > 0) {
        var leftS = sentToday, leftW = 1, dayOpens = 0;
        for (var v = 0; v < 3; v++) {
          var nv = v === 2 ? leftS : rng.binomial(leftS, TRS.alloc[v] / leftW);
          leftS -= nv; leftW -= TRS.alloc[v];
          var nCtl = rng.binomial(nv, 0.1);
          [[nv - nCtl, 'trt'], [nCtl, 'ctl']].forEach(function (cell) {
            var sent = cell[0]; if (!sent) return;
            var deliv = rng.binomial(sent, 0.985), op = rng.binomial(deliv, TRS.pOpen);
            var cl = rng.binomial(op, Math.min(0.9, TRS.pClick * TRS.clickMul[v])), cv = rng.binomial(cl, TRS.pConv);
            var un = rng.binomial(deliv, 0.0016), rev = 0;
            for (var b = 0; b < cv; b++) {
              var r = TRS.price * rng.lognormal(0, 0.35) * (1 - TRS.discount);
              rev += r;
              var who = emailable[rng.int(emailable.length)];
              var react = bookOrder(P, who, r, d);
              E.rev[who] += r; E.flags[who] |= 7;
              e.tot[F.REACT] += react; cd.tot[F.REACT] += react;
            }
            dayOpens += op; buyers += cv;
            var cells = [cd.tot, fact(cd.ch, 'email'), fact(cell[1] === 'ctl' ? cd.ctl : cd.trt, 'email'), fact(cd.v, vids[v]), e.tot];
            addTo(cells, F.SENT, sent); addTo(cells, F.DELIV, deliv); addTo(cells, F.OPEN, op); addTo(cells, F.CLICK, cl);
            addTo(cells, F.CONV, cv); addTo(cells, F.REV, rev); addTo(cells, F.UNSUB, un); addTo(cells, F.COST, sent * 0.03);
            cd.attrLast.email = (cd.attrLast.email || 0) + rev;
            cd.attrLin.email = (cd.attrLin.email || 0) + rev;
          });
        }
        if (d === TRS.start || d === TRS.start + 1) opened += dayOpens;
      }
      if (d === TRS.start + 1) {
        var non = Math.max(0, N - opened);
        waves[TRS.start + 2] = ['s6', non];
        campDay(days[TRS.start + 2 - DAY0], TRS.id).steps.s4 = [0, Math.min(N, opened), non];
      }
      if (d === TRS.start + 4) {
        var nb = Math.max(0, N - buyers);
        waves[TRS.start + 5] = ['s9', nb];
        campDay(days[TRS.start + 5 - DAY0], TRS.id).steps.s8 = [0, N - nb, nb];
      }
      // social ads
      var S = TRS.socialBudget / nDays;
      if (curve && S > 0) {
        var R = curve.A * (1 - Math.exp(-S / curve.B));
        var conv = rng.poisson(R * season(d) / TRS.price);
        var impr = S / 9 * 1000, clicks = rng.binomial(Math.round(impr), 0.008);
        var chF = fact(cd.ch, 'social'), fa = fact(cd.v, svids[0]), fb = fact(cd.v, svids[1]);
        addTo([cd.tot, chF, e.tot], F.COST, S); addTo([cd.tot, chF, e.tot], F.IMPR, impr); addTo([cd.tot, chF, e.tot], F.CLICK, clicks);
        fa[F.COST] += S * 0.5; fb[F.COST] += S * 0.5; fa[F.IMPR] += impr * 0.5; fb[F.IMPR] += impr * 0.5;
        fa[F.CLICK] += Math.round(clicks * 0.45); fb[F.CLICK] += clicks - Math.round(clicks * 0.45);
        for (var x = 0; x < conv; x++) {
          var rv = TRS.price * rng.lognormal(0, 0.35) * (1 - TRS.discount), react2 = 0;
          if (adsIdx.length) {
            var w = adsIdx[pickCum(adsCum, adsTot, rng.float())];
            react2 = bookOrder(P, w, rv, d); E.rev[w] += rv; E.flags[w] |= 4;
          }
          var vf = rng.float() < TRS.socialSplit[1] ? fb : fa;
          addTo([cd.tot, chF, e.tot, vf], F.CONV, 1); addTo([cd.tot, chF, e.tot, vf], F.REV, rv); addTo([cd.tot, chF, e.tot, vf], F.REACT, react2);
          cd.attrLast.social = (cd.attrLast.social || 0) + rv;
          cd.attrLin.social = (cd.attrLin.social || 0) + rv;
        }
      }
    };
  }

  function organicDay(world, seed, d, recCache) {
    var P = world.profiles, n = P.n, base = world._gen.base, prices = world._gen.prices, F = MC.F;
    var cum = recCache.cum, s = 0;
    for (var i = 0; i < n; i++) {
      var lo = P.lastOrder[i], rec = lo === D.NEVER ? 365 : Math.min(365, Math.max(0, d - lo));
      s += sig(base[i] + ORG.rec * rec);
      cum[i] = s;
    }
    var rng = MC.rng.fork(seed, 'data', 'organic', d), e = world.metrics.days[d - DAY0];
    var orders = rng.poisson(s * season(d));
    for (var k = 0; k < orders; k++) {
      var j = pickCum(cum, s, rng.float());
      var rev = prices[P.cat[j]] * rng.lognormal(0, 0.35);
      var react = bookOrder(P, j, rev, d);
      e.org[F.CONV] += 1; e.org[F.REV] += rev; e.org[F.REACT] += react;
      e.tot[F.CONV] += 1; e.tot[F.REV] += rev; e.tot[F.REACT] += react;
    }
  }

  function makeHistory(world, seed) {
    var P = world.profiles, n = P.n, F = MC.F;
    for (var d = DAY0; d <= 0; d++) world.metrics.days.push({ day: d, tot: newFact(), org: newFact(), c: {} });
    // customers who joined during the history window placed their first order on signup day
    var rng = MC.rng.fork(seed, 'data', 'joiners'), i;
    for (i = 0; i < n; i++) {
      if (P.tenure[i] > 60 || P.tenure[i] < 1 || rng.float() > 0.6) continue;
      var jd = -P.tenure[i], rev = world._gen.prices[P.cat[i]] * rng.lognormal(0, 0.35);
      bookOrder(P, i, rev, jd);
      var e = world.metrics.days[jd - DAY0];
      e.org[F.CONV] += 1; e.org[F.REV] += rev; e.org[F.REACT] += 1;
      e.tot[F.CONV] += 1; e.tot[F.REV] += rev; e.tot[F.REACT] += 1;
    }
    var runners = MC.segments.evaluate(world, D.SEGMENTS_SEED.filter(function (s) { return s.id === 's-runners'; })[0].rule).bits;
    var members = [];
    for (i = 0; i < n; i++) if (runners[i]) members.push(i);
    var cache = { cum: new Float64Array(n) }, trsStep = trsSetup(world, seed, members);
    for (var d2 = DAY0; d2 < 0; d2++) {
      // propensity training snapshot: features as of day -8, label = ordered in days -7..-1
      if (d2 === -7) world.modelState.snap = MC.models.featureMatrix(world, -8);
      organicDay(world, seed, d2, cache);
      trsStep(d2);
    }
    // tiers from lifetime spend
    for (i = 0; i < n; i++) {
      var sp = P.spend[i];
      P.tier[i] = sp >= TIER_SPEND[2] ? 3 : (sp >= TIER_SPEND[1] ? 2 : (sp >= TIER_SPEND[0] ? 1 : 0));
    }
    U().bump(world, 'profiles', 'metrics');
  }

  /* ---------------- seeded segments and campaigns (§10.10) ---------------- */
  function C(attr, cmp, value) { return { attr: attr, cmp: cmp, value: value }; }
  D.SEGMENTS_SEED = [
    { id: 's-layer', name: 'Cold-weather shoppers', rule: { op: 'all', items: [C('affApparel', 'gte', 0.3), C('region', 'in', ['pnw', 'mountain', 'midwest', 'northeast'])] } },
    { id: 's-lapsed', name: 'Lapsed hikers 120d+', rule: { op: 'all', items: [C('lastOrderDays', 'gt', 120), C('affHike', 'gte', 0.3)] } },
    { id: 's-campers', name: 'Car campers', rule: { op: 'all', items: [C('affCamp', 'gte', 0.35)] } },
    { id: 's-loyal', name: 'Summit & Peak members', rule: { op: 'all', items: [C('tier', 'in', ['summit', 'peak'])] } },
    { id: 's-runners', name: 'Trail runners', rule: { op: 'all', items: [C('affRun', 'gte', 0.35)] } },
    { id: 's-gift', name: 'Gift givers', rule: { op: 'any', items: [C('orders', 'gte', 4), C('aov', 'gte', 120)] } },
    { id: 's-pnw', name: 'Pacific Northwest', rule: { op: 'all', items: [C('region', 'in', ['pnw'])] } },
    { id: 's-highltv', name: 'High predicted LTV', rule: { op: 'all', items: [C('ltv', 'gte', 480)] } },
    { id: 's-new', name: 'New customers (90 days)', rule: { op: 'all', items: [C('tenureDays', 'lt', 90)] } },
    { id: 's-email', name: 'Email subscribers', rule: { op: 'all', items: [C('canEmail', 'is', true)] } }   // entry audience of the always-on programs
  ];
  function tk(d, h) { return d * 24 + (h || 0); }
  D.CAMPAIGNS_SEED = [
    { id: 'c-wll', name: 'Winter Layering Launch', status: 'live', goal: { type: 'revenue', target: 38000 }, start: 0, end: tk(21), segmentId: 's-layer',
      channels: ['email', 'push', 'social', 'web'], tone: 'adventurous', offer: 'none', productFocus: 'p-insulated-jacket',
      budget: { email: 900, push: 300, social: 4400, web: 3400 }, sendHour: { email: 9, push: 18 }, created: tk(-12, 10), eventDay: null,
      brief: 'Launch the winter layering collection to cold-weather shoppers before the first frost, led by the Summit Insulated Jacket. Social ads build reach while email and push convert.' },
    { id: 'c-lhw', name: 'Lapsed Hiker Win-back', status: 'live', goal: { type: 'reactivation', target: 75 }, start: 0, end: tk(26), segmentId: 's-lapsed',
      channels: ['email', 'sms', 'social'], tone: 'warm', offer: 'pct15', productFocus: 'p-trail-boot',
      budget: { email: 400, sms: 900, social: 4700 }, sendHour: { email: 10, sms: 12 }, created: tk(-10, 14), eventDay: null,
      program: { trigger: { type: 'no_order', days: 120 }, reentry: { mode: 'days', days: 90 }, priority: 4, onConflict: 'skip', exit: { onOrder: true }, template: 'winback' },
      brief: 'Win back hikers who haven’t ordered in over 120 days with 15% off the Ridgeline Trail Boot. A text nudges anyone who skips the first email.' },
    { id: 'c-cks', name: 'Camp Kitchen Bundle', status: 'scheduled', goal: { type: 'conversions', target: 195 }, start: 10, end: tk(14), segmentId: 's-campers',
      channels: ['email', 'push', 'social'], tone: 'practical', offer: 'freeship', productFocus: 'p-camp-stove',
      budget: { email: 300, push: 100, social: 3800 }, sendHour: { email: 10, push: 17 }, created: tk(-6, 11), eventDay: null,
      brief: 'Bundle the Basecamp stove with camp kitchen add-ons for car campers. Free shipping removes the last objection before winter trips.' },
    { id: 'c-bfe', name: 'Black Friday Early Access', status: 'scheduled', goal: { type: 'revenue', target: 48000 }, start: tk(17), end: tk(21), segmentId: 's-loyal',
      channels: ['email', 'sms', 'push', 'social', 'web'], tone: 'urgent', offer: 'pct25', productFocus: null,
      budget: { email: 400, sms: 800, push: 100, social: 4800, web: 3500 }, sendHour: { email: 8, sms: 11, push: 19 }, created: tk(-4, 16), eventDay: 20,
      brief: 'Give Summit and Peak members first access to Black Friday pricing: 25% off sitewide on every channel for four days.' },
    { id: 'c-hgg', name: 'Holiday Gift Guide', status: 'draft', goal: { type: 'revenue', target: 30000 }, start: tk(25, 9), end: tk(46), segmentId: 's-gift',
      channels: ['email', 'push', 'web'], tone: 'warm', offer: 'gift', productFocus: null,
      budget: { email: 600, push: 200, web: 7200 }, sendHour: { email: 10, push: 18 }, created: tk(-1, 15), eventDay: null,
      brief: 'A holiday gift guide for customers who order often or spend big, with a free gift on every order through mid-December.' },
    { id: 'c-trs', name: 'Fall Trail Running Sale', status: 'completed', goal: { type: 'conversions', target: 150 }, start: tk(-40), end: tk(-19), segmentId: 's-runners',
      channels: ['email', 'social'], tone: 'practical', offer: 'pct15', productFocus: 'p-trail-shoe',
      budget: { email: 500, social: 3500 }, sendHour: { email: 10 }, created: tk(-47, 10), eventDay: null,
      brief: 'Fall sale on trail running shoes and kit for the trail runners segment, 15% off for three weeks in October.' }
  ];

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function makeSegments(world) {
    var byId = {}, order = [];
    D.SEGMENTS_SEED.forEach(function (s) {
      byId[s.id] = { id: s.id, name: s.name, rule: clone(s.rule), author: 'user', createdTick: -24 * 30, ver: 1,
        count: 0, countDay: 0, countHist: [], updatedBy: 'user', updatedTick: -24 * 30 };
      order.push(s.id);
    });
    world.segments = { byId: byId, order: order };
  }

  /* The sample story is written around a fixed week, but the real date moves on. The hero win-back campaign never ends before "now":
     once the clock passes its seeded end it runs to a few days past the boot day, and the goal's deadline moves with it (same distance). */
  D.heroEndDay = function () { return Math.max(26, Math.floor((D.seedTarget || 0) / 24) + 3); };
  function makeCampaigns(world, seed) {
    var cById = {}, vById = {}, order = [];
    D.CAMPAIGNS_SEED.forEach(function (s0) {
      var s = s0.id === 'c-lhw' ? Object.assign({}, s0, { end: tk(D.heroEndDay()) }) : s0;
      if (s0.status === 'draft') {   /* a draft has not started: once the real date passes its seeded start, it starts two days after the boot day */
        var nowDay = Math.floor((D.seedTarget || 0) / 24), st0 = Math.max(s0.start, tk(nowDay + 2, 9));
        if (st0 !== s0.start) s = Object.assign({}, s0, { start: st0, end: Math.max(s0.end, st0 + 24 * 14) });
      }
      var vStatus = s.status === 'draft' ? 'draft' : (s.status === 'completed' ? 'retired' : 'live');
      var alloc = {}, total = 0, byChannel = {};
      s.channels.forEach(function (ch) {
        byChannel[ch] = s.budget[ch] || 0; total += byChannel[ch];
        var paid = MC.CH.PAID.indexOf(ch) >= 0, count = paid ? 2 : 3, shares = paid ? [0.5, 0.5] : [0.5, 0.3, 0.2];
        var drafts = MC.copy.generate({ channel: ch, tone: s.tone, productId: s.productFocus, offer: s.offer, count: count,
          seedKey: 'seed:' + s.id + ':' + ch }, seed);
        alloc[ch] = {};
        drafts.forEach(function (dr, k) {
          var letter = String.fromCharCode(97 + k);
          var vid = 'v-' + s.id.slice(2) + '-' + ch + '-' + letter;
          vById[vid] = { id: vid, campaignId: s.id, channel: ch, name: dr.name, status: vStatus, ctlStatus: vStatus, ver: 1, author: 'user',
            fields: dr.fields, tone: dr.tone, offer: dr.offer, productId: dr.productId, createdTick: s.created,
            predicted: { score: dr.predicted.score, open: dr.predicted.open, click: dr.predicted.click }, updatedBy: 'user', updatedTick: s.created };
          alloc[ch][vid] = shares[k];
        });
      });
      var sendHour = {};
      MC.CH.OWNED.forEach(function (ch) { if (s.channels.indexOf(ch) >= 0) sendHour[ch] = s.sendHour[ch] !== undefined ? s.sendHour[ch] : 10; });
      cById[s.id] = {
        id: s.id, name: s.name, status: s.status, ver: 1, goal: clone(s.goal), startTick: s.start, endTick: s.end,
        segmentId: s.segmentId, suppress: [], include: [], channels: s.channels.slice(), productFocus: s.productFocus,
        tone: s.tone, offer: s.offer, budget: { total: total, byChannel: byChannel }, alloc: alloc, sendHour: sendHour,
        channelPaused: {}, journey: { steps: D.journeyTemplate(s.goal.type, s.channels) }, holdoutPct: 10, createdBy: 'user',
        brief: s.brief, program: s.program ? clone(s.program) : undefined, createdTick: s.created, eventDay: s.eventDay, updatedBy: 'user', updatedTick: s.created,
        ctl: { alloc: clone(alloc), sendHour: clone(sendHour), channelPaused: {} }
      };
      order.push(s.id);
    });
    world.campaigns = { byId: cById, order: order, all: order.slice() };
    world.variants = { byId: vById };
  }

  /* ---------------- seeded always-on programs (Phase 3, lane P) ----------------
     Two lifecycle programs run from the start so the coverage map is meaningful: a welcome series on sign-up and a post-purchase
     thank-you three days after an order. They are built from the same templates the Always-on tab and the Planner use
     (js/core/programs.js) and added after the six campaigns, so nothing that came before changes its place. */
  D.PROGRAMS_SEED = [['c-wel', 'welcome', 'Welcome series'], ['c-pop', 'post_purchase', 'Post-purchase thank-you']];
  function makePrograms(world, seed) {
    var PR = MC.programs, cs = world.campaigns, cById = Object.assign({}, cs.byId), order = cs.order.slice(), all = (cs.all || cs.order).slice(), vById = Object.assign({}, world.variants.byId);
    D.PROGRAMS_SEED.forEach(function (x) {
      var cid = x[0], pl = PR.draft(world, x[1], { name: x[2] }), spec = pl.campaign, alloc = {};
      var vmap = {};
      pl.variants.forEach(function (v, k) {
        var letter = String.fromCharCode(97 + (k % 2)), vid = 'v-' + cid.slice(2) + '-' + v.channel + '-' + letter;
        vmap[v.tmpId] = vid;
        vById[vid] = { id: vid, campaignId: cid, channel: v.channel, name: v.name, status: 'live', ctlStatus: 'live', ver: 1, author: 'user', fields: v.fields, tone: v.tone, offer: v.offer,
          productId: v.productId, createdTick: -24 * 7, predicted: { score: v.predicted.score, open: v.predicted.open, click: v.predicted.click }, updatedBy: 'user', updatedTick: -24 * 7 };
      });
      Object.keys(spec.alloc).forEach(function (ch) { alloc[ch] = {}; Object.keys(spec.alloc[ch]).forEach(function (t) { alloc[ch][vmap[t]] = spec.alloc[ch][t]; }); });
      var sendHour = {};
      MC.CH.OWNED.forEach(function (ch) { if (spec.channels.indexOf(ch) >= 0) sendHour[ch] = spec.sendHour[ch] !== undefined ? spec.sendHour[ch] : 10; });
      cById[cid] = {
        id: cid, name: spec.name, status: 'live', ver: 1, goal: clone(spec.goal), startTick: 0, endTick: 365 * 24, segmentId: spec.segmentId, suppress: [], include: [],
        channels: spec.channels.slice(), productFocus: null, tone: spec.tone, offer: spec.offer, budget: clone(spec.budget), alloc: alloc, sendHour: sendHour, channelPaused: {},
        journey: { steps: clone(spec.journey.steps) }, holdoutPct: 10, createdBy: 'user', brief: spec.brief, program: clone(spec.program), createdTick: -24 * 7, eventDay: null,
        updatedBy: 'user', updatedTick: -24 * 7, ctl: { alloc: clone(alloc), sendHour: clone(sendHour), channelPaused: {} }
      };
      order.push(cid); all.push(cid);
    });
    world.campaigns = { byId: cById, order: order, all: all };
    world.variants = { byId: vById };
    /* P9-D (M-12): one running and one decided test, so stages, method and the decision can be seen in the sample. Data only: no sim input. */
    var nowT = D.seedTarget || 0;
    if (cById['c-lhw'] && cById['c-trs'] && vById['v-lhw-email-a'] && vById['v-lhw-email-b'] && vById['v-trs-email-a'] && vById['v-trs-email-b']) {
      world.experiments = { order: ['x-s1', 'x-s2'], byId: {
        'x-s1': { id: 'x-s1', question: 'Does a shorter subject line get more clicks on the win-back email?', kind: 'variants', hypothesis: 'A shorter subject gets more people to open and click.',
          target: { campaignId: 'c-lhw', channel: 'email' }, variants: ['v-lhw-email-a', 'v-lhw-email-b'], control: 'v-lhw-email-a', split: { 'v-lhw-email-a': 0.5, 'v-lhw-email-b': 0.5 },
          primary: 'click_rate', guardrails: [], mde: 0.2, alpha: 0.05, power: 0.8, plan: null, status: 'running', createdTick: nowT - 24 * 6, createdBy: 'agent:optimizer', startTick: nowT - 24 * 5, endTick: null, priorAlloc: null, decision: null, ver: 2 },
        'x-s2': { id: 'x-s2', question: 'Does the shorter subject line get more clicks?', kind: 'variants', hypothesis: 'Under 40 characters gets more clicks.',
          target: { campaignId: 'c-trs', channel: 'email' }, variants: ['v-trs-email-a', 'v-trs-email-b'], control: 'v-trs-email-a', split: { 'v-trs-email-a': 0.5, 'v-trs-email-b': 0.5 },
          primary: 'click_rate', guardrails: [], mde: 0.1, alpha: 0.05, power: 0.8, plan: null, status: 'decided', createdTick: nowT - 24 * 30, createdBy: 'agent:optimizer', startTick: nowT - 24 * 28, endTick: nowT - 24 * 14, priorAlloc: null,
          decision: { kind: 'ship', variantId: 'v-trs-email-b', tick: nowT - 24 * 14, reason: 'Clicks were higher with the shorter subject and the range stayed above zero.', by: 'user' },
          result: { state: 'winner', headline: 'The shorter subject got more clicks.', tick: nowT - 24 * 14, n: 2400, effect: { value: 0.12, lo: 0.04, hi: 0.2 }, method: 'fixed', srm: false }, ver: 3 }
      } };
    }
  }

  /* ---------------- seeded content: blocks and messages (docs/CONTENT.md) ----------------
     The six campaigns' copy is migrated into reusable blocks: the same offers, calls to action, claims and images run
     across campaigns, and each campaign tests angles against each other (trail season, warmth, gifting, urgency).
     Every seeded variant is then re-rendered from its message and linked (messageId, renderedVer, pinned block versions). */
  function bk(id, kind, value, tags, tick) {
    return { id: id, kind: kind, value: value, tags: tags, locale: 'en-US', ver: 1, review: 'approved', author: 'user', createdTick: tick,
      updatedBy: 'user', updatedTick: tick, history: [{ ver: 1, value: clone(value), tags: clone(tags), by: 'user', tick: tick, note: null }] };
  }
  function offerVal(type) {
    var T = { pct15: ['Take 15% off your order.', '15% off your order.'], pct25: ['Take 25% off your order.', '25% off your order.'],
      freeship: ['Shipping is on us.', 'Free shipping on your order.'], gift: ['Every order ships with a free gift.', 'Free gift with every order.'] }[type];
    return { type: type, text: T[0], short: T[1] };
  }
  // [id, kind, value, tags]; created ticks follow the first campaign that used the block.
  D.BLOCKS_SEED = [
    // headlines: trail season
    ['b-h-trail-frost', 'headline', 'Trail season runs late. Gear up for it.', { angle: 'trail-season', tone: 'adventurous', season: 'fall' }],
    ['b-h-trail-shoulder', 'headline', 'Shoulder season is trail season', { angle: 'trail-season', tone: 'practical', season: 'fall' }],
    ['b-h-trail-light', 'headline', 'Short days, long trails', { angle: 'trail-season', tone: 'adventurous', season: 'fall' }],
    ['b-h-trail-run', 'headline', 'Frosty mornings, fast trails', { angle: 'trail-season', tone: 'adventurous', season: 'fall', product: 'p-trail-shoe' }],
    ['b-h-trail-short', 'headline', 'Trail season is here', { angle: 'trail-season', tone: 'adventurous', season: 'fall' }],
    // headlines: warmth and comfort
    ['b-h-warm-layers', 'headline', 'Warm layers, warmer welcomes', { angle: 'warmth', tone: 'warm' }],
    ['b-h-warm-thanks', 'headline', 'Thanks for getting outside with us', { angle: 'warmth', tone: 'warm' }],
    ['b-h-warm-cozy', 'headline', 'Cozy evenings and early starts, covered', { angle: 'warmth', tone: 'warm' }],
    ['b-h-warm-back', 'headline', 'We saved your spot on the trail', { angle: 'warmth', tone: 'warm' }],
    // headlines: gifting
    ['b-h-gift-guide', 'headline', 'Gifts for the people who live outside', { angle: 'gifting', tone: 'warm', season: 'holiday' }],
    ['b-h-gift-pick', 'headline', 'Picked for the person on your list', { angle: 'gifting', tone: 'warm', season: 'holiday' }],
    // headlines: urgency (backed only by a real campaign end date)
    ['b-h-urg-friday', 'headline', 'Early access through Friday', { angle: 'urgency', tone: 'urgent' }],
    ['b-h-urg-gear', 'headline', 'Gear up before the offer ends', { angle: 'urgency', tone: 'urgent' }],
    ['b-h-urg-week', 'headline', 'This week only: take your pick', { angle: 'urgency', tone: 'urgent' }],
    // headlines: practical
    ['b-h-util-check', 'headline', 'The checklist for cold-night camping', { angle: 'utility', tone: 'practical' }],
    // bodies
    ['b-bd-trail-1', 'body', 'Hi {first_name}, shoulder season is when the trails empty out and the views open up. Pack layers you can trust and go farther.', { angle: 'trail-season', tone: 'adventurous' }],
    ['b-bd-trail-2', 'body', 'The big days start early. Check the forecast, pack the right layers and head for the ridge.', { angle: 'trail-season', tone: 'adventurous' }],
    ['b-bd-run-1', 'body', 'Frost on the trail means quiet, fast miles. Our trail shoes and layers are ready when you are.', { angle: 'trail-season', tone: 'practical', product: 'p-trail-shoe' }],
    ['b-bd-warm-1', 'body', 'Hi {first_name}, thank you for exploring with us. Our crew picked gear we would hand to a friend.', { angle: 'warmth', tone: 'warm' }],
    ['b-bd-warm-2', 'body', 'Hi {first_name}, it has been a while. The trails are still here, and we picked a few things to get you back out.', { angle: 'warmth', tone: 'warm' }],
    ['b-bd-gift-1', 'body', 'Hi {first_name}, our gift guide is up. Warm layers, camp kit and trail gear, picked for the people on your list.', { angle: 'gifting', tone: 'warm', season: 'holiday' }],
    ['b-bd-urg-1', 'body', '{first_name}, there is still time to get set for the season. Order today and be ready.', { angle: 'urgency', tone: 'urgent' }],
    ['b-bd-camp-1', 'body', 'Hi {first_name}, the Basecamp stove and kitchen kit are built for cold-night camping. Light, tough and easy to pack.', { angle: 'utility', tone: 'practical', product: 'p-camp-stove' }],
    // offers
    ['b-of-pct15', 'offer', offerVal('pct15'), { offerType: 'pct15' }],
    ['b-of-pct25', 'offer', offerVal('pct25'), { offerType: 'pct25' }],
    ['b-of-freeship', 'offer', offerVal('freeship'), { offerType: 'freeship' }],
    ['b-of-gift', 'offer', offerVal('gift'), { offerType: 'gift' }],
    // calls to action
    ['b-cta-shop', 'cta', 'Shop now', { angle: 'neutral' }],
    ['b-cta-gearup', 'cta', 'Gear up', { angle: 'neutral' }],
    ['b-cta-look', 'cta', 'Take a look', { angle: 'neutral' }],
    ['b-cta-kit', 'cta', 'Build your kit', { angle: 'neutral' }],
    ['b-cta-claim', 'cta', 'Claim your offer', { angle: 'neutral' }],
    // images
    ['b-im-trail', 'image', { imageId: 'scene-trail' }, { angle: 'trail-season' }],
    ['b-im-snow', 'image', { imageId: 'scene-snow' }, { angle: 'warmth' }],
    ['b-im-campfire', 'image', { imageId: 'scene-campfire' }, { angle: 'utility' }],
    ['b-im-forest', 'image', { imageId: 'scene-forest' }, { angle: 'trail-season' }],
    // approved claims
    ['b-cl-returns', 'claim', 'Free returns within 60 days', { angle: 'neutral' }],
    ['b-cl-primaloft', 'claim', 'PrimaLoft insulation', { angle: 'neutral', product: 'p-insulated-jacket' }],
    ['b-cl-tested', 'claim', 'Field-tested by the Fernway crew', { angle: 'neutral' }],
    // products
    ['b-pr-jacket', 'product', { productId: 'p-insulated-jacket' }, { product: 'p-insulated-jacket' }],
    ['b-pr-boot', 'product', { productId: 'p-trail-boot' }, { product: 'p-trail-boot' }],
    ['b-pr-stove', 'product', { productId: 'p-camp-stove' }, { product: 'p-camp-stove' }],
    ['b-pr-shoe', 'product', { productId: 'p-trail-shoe' }, { product: 'p-trail-shoe' }],
    // sign-offs
    ['b-so-crew', 'signoff', 'From the Fernway crew.', { angle: 'warmth' }],
    ['b-so-thanks', 'signoff', 'Thank you for exploring with us.', { angle: 'warmth' }]
  ];
  // Messages per campaign: a, b and c mirror the seeded variants A, B and C in every channel.
  // [campaign, letter, headline, body, offer, cta, image, product, claims[], signoff]
  D.MESSAGES_SEED = [
    ['c-wll', 'a', 'b-h-trail-frost', 'b-bd-trail-1', null, 'b-cta-gearup', 'b-im-snow', 'b-pr-jacket', ['b-cl-primaloft'], 'b-so-crew'],
    ['c-wll', 'b', 'b-h-warm-layers', 'b-bd-warm-1', null, 'b-cta-look', 'b-im-snow', 'b-pr-jacket', ['b-cl-returns'], 'b-so-crew'],
    ['c-wll', 'c', 'b-h-urg-gear', 'b-bd-urg-1', null, 'b-cta-shop', 'b-im-trail', 'b-pr-jacket', ['b-cl-returns'], null],
    ['c-lhw', 'a', 'b-h-warm-back', 'b-bd-warm-2', 'b-of-pct15', 'b-cta-look', 'b-im-trail', 'b-pr-boot', ['b-cl-returns'], 'b-so-thanks'],
    ['c-lhw', 'b', 'b-h-trail-shoulder', 'b-bd-trail-1', 'b-of-pct15', 'b-cta-shop', 'b-im-trail', 'b-pr-boot', ['b-cl-tested'], null],
    ['c-lhw', 'c', 'b-h-urg-week', 'b-bd-urg-1', 'b-of-pct15', 'b-cta-claim', 'b-im-trail', 'b-pr-boot', ['b-cl-returns'], null],
    ['c-cks', 'a', 'b-h-util-check', 'b-bd-camp-1', 'b-of-freeship', 'b-cta-kit', 'b-im-campfire', 'b-pr-stove', ['b-cl-returns'], null],
    ['c-cks', 'b', 'b-h-trail-light', 'b-bd-trail-2', 'b-of-freeship', 'b-cta-shop', 'b-im-campfire', 'b-pr-stove', ['b-cl-tested'], null],
    ['c-cks', 'c', 'b-h-urg-gear', 'b-bd-urg-1', 'b-of-freeship', 'b-cta-claim', 'b-im-campfire', 'b-pr-stove', ['b-cl-returns'], null],
    ['c-bfe', 'a', 'b-h-urg-friday', 'b-bd-urg-1', 'b-of-pct25', 'b-cta-claim', 'b-im-snow', null, ['b-cl-returns'], 'b-so-crew'],
    ['c-bfe', 'b', 'b-h-trail-frost', 'b-bd-trail-2', 'b-of-pct25', 'b-cta-shop', 'b-im-trail', null, ['b-cl-returns'], 'b-so-crew'],
    ['c-bfe', 'c', 'b-h-warm-thanks', 'b-bd-warm-1', 'b-of-pct25', 'b-cta-look', 'b-im-snow', null, ['b-cl-returns'], 'b-so-thanks'],
    ['c-hgg', 'a', 'b-h-gift-guide', 'b-bd-gift-1', 'b-of-gift', 'b-cta-look', 'b-im-snow', null, ['b-cl-returns'], 'b-so-crew'],
    ['c-hgg', 'b', 'b-h-gift-pick', 'b-bd-gift-1', 'b-of-gift', 'b-cta-shop', 'b-im-campfire', null, ['b-cl-returns'], 'b-so-thanks'],
    ['c-hgg', 'c', 'b-h-warm-cozy', 'b-bd-warm-1', 'b-of-gift', 'b-cta-look', 'b-im-campfire', null, ['b-cl-returns'], 'b-so-crew'],
    ['c-trs', 'a', 'b-h-trail-run', 'b-bd-run-1', 'b-of-pct15', 'b-cta-shop', 'b-im-forest', 'b-pr-shoe', ['b-cl-tested'], null],
    ['c-trs', 'b', 'b-h-trail-short', 'b-bd-run-1', 'b-of-pct15', 'b-cta-gearup', 'b-im-forest', 'b-pr-shoe', ['b-cl-returns'], null],
    ['c-trs', 'c', 'b-h-trail-shoulder', 'b-bd-trail-2', 'b-of-pct15', 'b-cta-look', 'b-im-trail', 'b-pr-shoe', ['b-cl-tested'], null]
  ];

  // Builds world.content and re-renders every seeded variant from its message (fields, link, pinned blocks).
  function makeContent(world) {
    if (!MC.content) return;
    var bById = {}, bOrder = [], mById = {}, mOrder = [], tickOf = {};
    D.CAMPAIGNS_SEED.forEach(function (s) { tickOf[s.id] = s.created; });
    var firstUse = {};
    D.MESSAGES_SEED.forEach(function (m) {
      [m[2], m[3], m[4], m[5], m[6], m[7], m[9]].concat(m[8]).forEach(function (id) { if (id && firstUse[id] === undefined) firstUse[id] = tickOf[m[0]]; });
    });
    D.BLOCKS_SEED.forEach(function (b) {
      bById[b[0]] = bk(b[0], b[1], b[2], b[3], firstUse[b[0]] !== undefined ? firstUse[b[0]] : -24 * 14);
      bOrder.push(b[0]);
    });
    D.MESSAGES_SEED.forEach(function (m) {
      var id = 'msg-' + m[0].slice(2) + '-' + m[1], camp = D.CAMPAIGNS_SEED.filter(function (c) { return c.id === m[0]; })[0];
      var hl = bById[m[2]], slots = { headline: m[2], body: m[3], cta: m[5], claims: m[8].slice() };
      if (m[4]) slots.offer = m[4];
      if (m[6]) slots.image = m[6];
      if (m[7]) slots.product = m[7];
      if (m[9]) slots.signoff = m[9];
      var tags = { angle: hl.tags.angle, tone: camp.tone };
      if (m[4]) tags.offerType = bById[m[4]].tags.offerType;
      mById[id] = { id: id, name: camp.name + ': ' + { 'trail-season': 'trail season', warmth: 'warmth', gifting: 'gifting', urgency: 'urgency', utility: 'practical' }[hl.tags.angle] + ' (' + m[1].toUpperCase() + ')',
        slots: slots, channelOverrides: {}, tags: tags, ver: 1, review: 'approved', author: 'user',
        createdTick: tickOf[m[0]], updatedBy: 'user', updatedTick: tickOf[m[0]], history: [{ ver: 1, kind: 'create', by: 'user', tick: tickOf[m[0]], note: null }] };
      mOrder.push(id);
    });
    // shorter headlines for the short channels where the long one gets cut
    mById['msg-wll-a'].channelOverrides = { sms: { headline: 'b-h-trail-short' }, push: { headline: 'b-h-trail-short' } };
    world.content = { blocks: { byId: bById, order: bOrder }, messages: { byId: mById, order: mOrder }, perf: {}, fat: {}, exp: {} };
    // migrate the seeded variants: variant k of a campaign channel is message k
    Object.keys(world.variants.byId).sort().forEach(function (vid) {
      var v = world.variants.byId[vid], letter = vid.charAt(vid.length - 1), mid = 'msg-' + v.campaignId.slice(2) + '-' + letter;
      var m = mById[mid];
      if (!m) return;
      var r = MC.content.render(world, mid, v.channel, { campaignId: v.campaignId });
      var nv = Object.assign({}, v, { fields: r.fields, messageId: mid, renderedVer: m.ver,
        blocks: r.blocksUsed.map(function (id) { return { id: id, ver: r.blockVers[id] }; }) });
      var sc = MC.copy.score(nv);
      nv.predicted = { score: sc.score, open: sc.predOpen, click: sc.predClick };
      nv.history = [{ kind: 'create', by: 'user', tick: v.createdTick, note: 'Rendered from ' + m.name, fields: clone(r.fields) }];
      world.variants.byId[vid] = nv;
    });
    world.latent.blocks = {};
  }

  var AGENT_FALLBACK = [['optimizer', 'autopilot', 6], ['sendtime', 'autopilot', 24], ['pacer', 'suggest', 24], ['guard', 'autopilot', 12],
    ['analyst', 'suggest', 6], ['copy', 'suggest', 48], ['scout', 'suggest', 48], ['planner', 'suggest', 168]];
  function makeAgents(world) {
    var byId = {}, order = [];
    var defs = (MC.runtime && typeof MC.runtime.defs === 'function') ? MC.runtime.defs() : [];
    var stats = function () { return { runs: 0, proposed: 0, applied: 0, auto: 0, rejected: 0, undone: 0, expired: 0, superseded: 0, expected: 0, realized: 0 }; };
    defs.forEach(function (def) {
      var a = typeof MC.runtime.newAgentEntity === 'function' ? MC.runtime.newAgentEntity(def) : null;
      if (!a) return;
      a.cooldowns = {}; a.stats = stats();
      byId[def.id] = a; order.push(def.id);
    });
    AGENT_FALLBACK.forEach(function (r) {
      if (byId[r[0]]) return;
      byId[r[0]] = { id: r[0], status: 'active', autonomy: r[1], cadence: r[2], params: {}, lastRunTick: null, runRequested: false,
        cooldowns: {}, ver: 1, stats: stats() };
      order.push(r[0]);
    });
    world.agents = { byId: byId, order: order };
  }

  /* ---------------- assembly ---------------- */
  // Calibrated so November lands at about 90-95% of goal with agents Off (§5.3, §10.10 calibration).
  // Separate November and December targets (keyed 'YYYY-MM'). November: about 93% of goal with agents off;
  // December needs the Holiday Gift Guide to launch and the season to hold, so it is a stretch without agents.
  D.MONTH_GOAL = { byMonth: {
    '2026-11': { revenue: 222000, conversions: 1620, roas: 4.0, unsubRate: 0.003 },
    '2026-12': { revenue: 126000, conversions: 860, roas: 3.6, unsubRate: 0.003 }
  } };

  function skeleton(seed) {
    return {
      meta: { seed: seed, tick: 0, tenant: 'Fernway Outfitters', sample: true, seedTarget: D.seedTarget || 0, day0: DAY0, monthGoal: clone(D.MONTH_GOAL), universalHoldoutPct: 5 },
      modelState: { coef: new Float64Array(8), snap: null, snapDay: -8 },
      seq: 0,
      rev: { profiles: 0, metrics: 0, enroll: 0, segCounts: 0 },
      catalog: { categories: D.CATEGORIES.map(function (c) { return { id: c.id, label: c.label }; }), products: D.PRODUCTS.map(function (p) { return clone(p); }) },
      profiles: null,
      latent: { profiles: null, variants: {}, curves: {}, blocks: {} },
      content: MC.content ? MC.content.empty() : undefined,
      segments: { byId: {}, order: [] },
      campaigns: { byId: {}, order: [], all: [] },
      variants: { byId: {} },
      enroll: {},
      metrics: { days: [], hours: {} },
      agents: { byId: {}, order: [] },
      proposals: { byId: {}, order: [], open: [] },
      missions: { byId: {}, order: [] },
      feed: [], insights: [],
      audit: { entries: [], head: '00000000' },
      guardrails: {
        freqCap: { email: 4, sms: 2, push: 5 }, quiet: { start: 21, end: 8, channels: ['sms', 'push'] },
        maxShiftPct: 20, minSample: 500, maxDailySpend: 2500, holdoutPct: 10, protectDrafts: true,
        brand: { banned: ['cheap', 'guaranteed', 'act now', '!!!'], smsOptOut: true, maxSubject: 60, maxGrade: 8, noAllCaps: true }
      },
      log: []
    };
  }


  /* ---------------- seeded missions (docs/AGENTIC.md "Seeded state") ----------------
     Two missions already running at boot, linked to existing campaigns and segments as artifacts. Numbers in the
     narration are read from the world; the first mission waits on one ask (so catch-up leaves it mid-execution), the
     second is monitoring with a re-plan in its history. */
  D.MISSIONS_SEED = [
    { id: 'm-lhw', goalText: 'Win back 400 lapsed hikers before Dec 15 without discounting more than 15%', campaignId: 'c-lhw', segmentId: 's-lapsed', goalDeadlineAfterEnd: 12 },
    { id: 'm-bfe', goalText: 'Hit $48k on Black Friday Early Access', campaignId: 'c-bfe', segmentId: 's-loyal' }
  ];
  // the seeded "Found ..." line: dated text (never wrong on its own) plus the live figure the readers re-read (MC.metrics.beatText)
  function foundBeat(world, sid, ch, label, tick, tail) {
    var a = MC.metrics.audience(world, sid, { channel: ch });
    if (!a) return null;
    return { text: MC.metrics.audienceFound(label, a.size, a.reachable, ch, 'on ' + MC.lead.dayShort(Math.floor(tick / 24))) + (tail ? ' ' + tail : ''), live: tail ? { k: 'aud', sid: sid, ch: ch, label: label, tail: tail } : { k: 'aud', sid: sid, ch: ch, label: label } };
  }
  function reachOf(world, sid, ch) {
    var bits = MC.segments.members(world, sid), P = world.profiles, bit = MC.CH.BIT[ch], n = 0, r = 0;
    for (var i = 0; i < P.n; i++) { if (!bits[i]) continue; n++; if ((P.consent[i] & bit) !== 0 && (P.unsub[i] & bit) === 0) r++; }
    return { n: n, reach: r };
  }
  function chWord(ch) { return ch === 'sms' ? 'SMS' : (MC.CH.LABEL[ch] || ch).toLowerCase(); }
  function joinWords(a) { return a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  function lc1(s) { return /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s; }
  function makeMissions(world) {
    if (!(MC.lead && MC.missions)) return;
    var L = MC.lead, byId = {}, order = [], fm = MC.fmt;
    function base(spec, created) {
      if (spec.goalDeadlineAfterEnd && D.heroEndDay() > 26) spec = Object.assign({}, spec, { goalText: spec.goalText.replace(/before [A-Z][a-z]{2} \d+/, 'before ' + fm.dayShort(D.heroEndDay() + spec.goalDeadlineAfterEnd)) });   /* moves with the campaign once the real date passes the seeded week */
      var pl = L.plan(world, spec.goalText);
      return { pl: pl, m: { id: spec.id, title: pl.title, goalText: spec.goalText, objective: pl.objective, status: 'running', phase: 'executing', createdTick: created,
        brain: 'rules', plan: pl.plan, asks: [], artifacts: [], log: [], progress: { value: 0, target: pl.objective.target, forecast: 0, lo: 0, hi: 0 },
        data: pl.data, replans: 0, lastReplanDay: null, lastCheckDay: null, lastBeatDay: null, resumeDay: null, steers: [] } };
    }
    function beat(m, tick, agentId, kind, text, ref, live) { var b = { tick: tick, agentId: agentId, kind: kind, text: text }; if (ref) b.ref = ref; if (live) b.live = live; m.log.push(b); }
    function stepDone(m, id, tick, patch) { m.plan = m.plan.map(function (s) { return s.id === id ? Object.assign({}, s, { status: 'done', startedTick: tick - 6, doneTick: tick }, patch || {}) : s; }); }

    // step.decision from the seeded numbers: what each agent weighed (real sizes, real allocations; angle lift comes from MC.affinity once
    // responses exist, which is not yet at generation, and the option says so)
    function opt(label, value, note) { return { label: label, value: value, note: note }; }
    function audienceDecision(spec) {
      var ids = ['s-lapsed', 's-layer', 's-loyal', 's-campers', 's-gift'].filter(function (id) { return world.segments.byId[id]; });
      if (ids.indexOf(spec.segmentId) < 0) ids.push(spec.segmentId);
      var opts = ids.map(function (id) { var r = MC.segments.evaluate(world, world.segments.byId[id].rule); return { id: id, n: r.count, label: world.segments.byId[id].name }; });
      var pick = opts.filter(function (o) { return o.id === spec.segmentId; })[0];
      return { options: opts.map(function (o) { return opt(o.label, fm.num(o.n) + ' people', o.id === spec.segmentId ? 'Matches the goal' : 'Different audience from the one the goal names'); }),
        chose: pick.label, why: 'It is the audience the goal names, and ' + fm.num(pick.n) + ' is enough to reach the target.' };
    }
    function channelDecision(c) {
      var chs = c.channels.slice().sort(function (a, z) { return (c.budget.byChannel[z] || 0) - (c.budget.byChannel[a] || 0) || (a < z ? -1 : 1); });
      return { options: chs.map(function (ch) { return opt(chWord(ch), fm.money(c.budget.byChannel[ch] || 0), (c.budget.byChannel[ch] || 0) === (c.budget.byChannel[chs[0]] || 0) ? 'Largest share' : 'Smaller share'); }),
        chose: chWord(chs[0]), why: chWord(chs[0]) + ' takes the largest share of ' + fm.money(c.budget.total) + '; the rest is split by what each channel returned per dollar.' };
    }
    function angleDecision(c) {
      var vs = MC.catalog.variantsOf(world, c.id).filter(function (v) { return v.channel === 'email'; }), AF = MC.affinity, seen = {}, opts = [];
      vs.forEach(function (v) {
        var pl = MC.sim._contentPlan ? MC.sim._contentPlan(world, v, 0, false) : null, a = pl && pl.pa >= 0 ? AF.ANGLES[pl.pa] : null;
        if (!a || seen[a]) return;
        seen[a] = true; opts.push(opt(AF.labelOf(a), 'No responses yet', 'Tested on this audience as the first wave goes out'));
      });
      if (opts.length < 2) return null;
      return { options: opts, chose: opts[0].label, why: 'The first wave tests every angle on this audience; Variant Optimizer shifts sends toward the one it responds to.' };
    }
    /* ---- 1. win back lapsed hikers: mid-execution, one ask waiting ---- */
    (function () {
      var spec = D.MISSIONS_SEED[0], c = world.campaigns.byId[spec.campaignId], sg = world.segments.byId[spec.segmentId];
      if (!c || !sg) return;
      var t0 = (D.seedTarget || 0) - 6 * 24, b = base(spec, t0), m = b.m, rc = reachOf(world, spec.segmentId, 'email');
      var lastDay = Math.floor((c.endTick - 1) / 24), by = m.objective.by, extra = Math.max(1, by - lastDay);
      var perDay = c.goal.target / Math.max(1, Math.round((c.endTick - c.startTick) / 24));
      var offerPct = { pct15: 15, pct25: 25 }[c.offer] || 0;
      m.plan = [
        L.step('s1', 'goal', 'Confirm the goal and set the plan', []),
        L.step('s2', 'audience', 'Find and size the lapsed hikers', ['s1']),
        L.step('s3', 'campaign', 'Run wave 1: ' + c.name, ['s2']),
        L.step('s4', 'extend', 'Run the win-back through ' + L.dayShort(by), ['s3']),
        L.step('s5', 'sendtime', 'Re-check send times as results come in', ['s4']),
        L.step('s6', 'pacer', 'Re-split the budget toward what is working', ['s4']),
        L.step('s7', 'monitor', 'Start tracking progress every day', ['s5', 's6'])
      ];
      m.data = Object.assign({}, m.data, { audience: { segmentId: spec.segmentId, resolvedId: spec.segmentId, label: 'lapsed hikers', hints: ['lapsed hikers'], size: rc.n, reach: rc.reach, primary: 'email' },
        linked: true, campaignId: c.id, channels: c.channels.slice(), missing: [] });
      beat(m, t0, 'lead', 'thought', L.voice.opening(m));
      beat(m, t0 + 1, 'lead', 'thought', 'Wave 1 was already running, so the plan builds on it instead of starting a second campaign.');
      stepDone(m, 's1', t0 + 2);
      var fb1 = foundBeat(world, spec.segmentId, 'email', 'lapsed hikers', t0 + 6);
      beat(m, t0 + 6, 'scout', 'did', fb1 ? fb1.text : 'Found the lapsed hikers (no order in 120+ days).', null, fb1 && fb1.live);
      stepDone(m, 's2', t0 + 6, { artifact: { kind: 'segment', id: spec.segmentId }, note: 'Found the lapsed hikers.', decision: audienceDecision(spec) });
      beat(m, t0 + 7, 'scout', 'handoff', 'Audience passed to Campaign Manager.');
      beat(m, t0 + 12, 'planner', 'did', 'Wave 1 is “' + c.name + '”: ' + joinWords(c.channels.map(chWord)) + (offerPct ? ', ' + offerPct + '% off' : '') + ', ' + fm.money(c.budget.total) + ', running through ' + L.dayShort(lastDay) + '.', null, { k: 'wave', sid: c.id, label: 'Wave 1' });
      stepDone(m, 's3', t0 + 12, { artifact: { kind: 'campaign', id: c.id }, note: 'Wave 1 is live.' });
      m.artifacts = [{ kind: 'segment', id: spec.segmentId }, { kind: 'campaign', id: c.id }];
      var ask = { id: 'a1', stepId: 's4', agentId: 'planner', kind: 'extend', blocking: true,
        question: 'Wave 1 stops on ' + L.dayShort(lastDay) + ', well before ' + L.dayShort(by) + '. Extend it so the ' + (offerPct || 15) + '% offer keeps running for ' + extra + ' more days?',
        why: 'On its own, wave 1 can’t reach 400 win-backs before it ends; it was planned for ' + fm.num(c.goal.target) + '. ' + (offerPct ? 'The offer stays at ' + offerPct + '%, inside your 15% limit.' : 'No deeper discount is involved.'),
        impact: { metric: 'win-backs', lo: Math.round(extra * perDay * 0.7), hi: Math.round(extra * perDay * 1.3) },
        options: ['Extend to ' + L.dayShort(by), 'Leave the end date'], default: 'Extend to ' + L.dayShort(by), status: 'open', answer: null, by: null, createdTick: t0 + 13, answeredTick: null };
      m.asks = [ask];
      m.plan = m.plan.map(function (s) { return s.id === 's4' ? Object.assign({}, s, { status: 'blocked', note: 'Waiting for your answer.' }) : s; });
      beat(m, t0 + 13, 'planner', 'ask', ask.question, 'a1');
      m.status = 'waiting';
      m.progress = { value: 0, target: m.objective.target, forecast: 0, lo: 0, hi: 0 };
      byId[m.id] = m; order.push(m.id);
    })();

    /* ---- 2. Black Friday Early Access: monitoring, one re-plan in its history ---- */
    (function () {
      var spec = D.MISSIONS_SEED[1], c = world.campaigns.byId[spec.campaignId], sg = world.segments.byId[spec.segmentId];
      if (!c || !sg) return;
      var t0 = (D.seedTarget || 0) - 4 * 24, b = base(spec, t0), m = b.m, rc = reachOf(world, spec.segmentId, 'email');
      var vs = MC.catalog.variantsOf(world, c.id), chs = c.channels.slice();
      var hours = MC.CH.OWNED.filter(function (ch) { return chs.indexOf(ch) >= 0; }).map(function (ch) { return chWord(ch) + ' at ' + fm.hour(c.sendHour[ch]); });
      var big = chs.slice().sort(function (a, z) { return (c.budget.byChannel[z] || 0) - (c.budget.byChannel[a] || 0) || (a < z ? -1 : 1); })[0];
      m.data = Object.assign({}, m.data, { audience: { segmentId: spec.segmentId, resolvedId: spec.segmentId, label: sg.name, hints: [], size: rc.n, reach: rc.reach, primary: 'email' },
        linked: true, campaignId: c.id, channels: chs, missing: [] });
      m.plan = m.plan.map(function (s) { return s; });
      beat(m, t0, 'lead', 'thought', L.voice.opening(m));
      beat(m, t0 + 1, 'lead', 'thought', L.voice.planned(m));
      stepDone(m, 's1', t0 + 3);
      var fb2 = foundBeat(world, spec.segmentId, 'email', lc1(sg.name), t0 + 6, 'They get first access.');
      beat(m, t0 + 6, 'scout', 'did', fb2 ? fb2.text : 'Found the ' + lc1(sg.name) + '. They get first access.', null, fb2 && fb2.live);
      stepDone(m, 's2', t0 + 6, { artifact: { kind: 'segment', id: spec.segmentId }, note: 'Found the members.', decision: audienceDecision(spec) });
      beat(m, t0 + 7, 'scout', 'handoff', 'Audience passed to Campaign Manager.');
      beat(m, t0 + 14, 'planner', 'did', '“' + c.name + '” covers ' + joinWords(chs.map(chWord)) + ' with ' + fm.money(c.budget.total) + ', starting ' + L.dayShort(Math.floor(c.startTick / 24)) + '.');
      stepDone(m, 's3', t0 + 14, { artifact: { kind: 'campaign', id: c.id }, note: 'Drafted and scheduled.' });
      beat(m, t0 + 20, 'copy', 'did', 'The campaign carries ' + vs.length + ' messages across ' + joinWords(chs.map(chWord)) + ', all checked against the brand book.');
      stepDone(m, 's4', t0 + 20, { note: vs.length + ' messages.', decision: angleDecision(c) || undefined });
      stepDone(m, 's5', t0 + 21, { note: 'Standing frequency caps apply.' });
      beat(m, t0 + 22, 'sendtime', 'did', 'Sends are set: ' + joinWords(hours) + '.');
      stepDone(m, 's6', t0 + 22, { note: joinWords(hours) });
      beat(m, t0 + 24, 'pacer', 'did', 'The ' + fm.money(c.budget.total) + ' is split across ' + joinWords(chs.map(chWord)) + '; ' + chWord(big) + ' takes the largest share at ' + fm.money(c.budget.byChannel[big] || 0) + '.');
      stepDone(m, 's7', t0 + 24, { note: 'Split set.', decision: channelDecision(c) });
      beat(m, t0 + 25, 'lead', 'did', 'Draft ready; every check passed.');
      stepDone(m, 's8', t0 + 26, { note: 'Handed over for sign-off.' });
      var launch = { id: 'a1', stepId: 's8', agentId: 'lead', kind: 'launch', blocking: false, question: '“' + c.name + '” is drafted. Ready to schedule it for ' + L.dayShort(Math.floor(c.startTick / 24)) + '?',
        why: 'Nothing sends until it passes the launch checklist and you schedule it.', impact: { metric: 'revenue', lo: 0, hi: 0 }, options: ['Yes, schedule it', 'Not yet'], default: 'Yes, schedule it',
        status: 'answered', answer: 'Yes, schedule it', by: 'manager', createdTick: t0 + 26, answeredTick: t0 + 30 };
      m.asks = [launch];
      beat(m, t0 + 26, 'lead', 'ask', launch.question, 'a1');
      beat(m, t0 + 30, 'lead', 'did', 'You answered: Yes, schedule it.', 'a1');
      beat(m, t0 + 31, 'lead', 'did', 'Scheduled in Campaigns for ' + L.dayShort(Math.floor(c.startTick / 24)) + '.');
      stepDone(m, 's9', t0 + 36, { note: 'Tracking daily.' });
      beat(m, t0 + 37, 'analyst', 'did', 'Daily check-in set for ' + fm.hour(9) + ' against ' + fm.money(m.objective.target) + ' in revenue ' + m.objective.deadlineText + '.');
      // the re-plan in its history
      var rt = t0 + 24 * 2 + 9;
      beat(m, rt, 'lead', 'replan', 'Reviewed the plan against the ' + fm.money(m.objective.target) + ' goal. With only a few days of runway the margin is thin, so Budget Pacer was asked to tilt spend toward the channels that return the most per dollar and Variant Optimizer to watch the first results closely.');
      m.plan = m.plan.concat([L.step('s10', 'pacer', 'Re-split the budget toward the higher-return channels', [])]);
      m.plan = m.plan.map(function (s) { return s.id === 's10' ? Object.assign({}, s, { status: 'done', startedTick: rt, doneTick: rt + 8, note: 'Budget tilted toward ' + chWord(big) + ' and the other high-return channels.' }) : s; });
      beat(m, rt + 8, 'pacer', 'did', 'Re-split the budget toward the channels returning the most per extra dollar; the ' + fm.money(c.budget.total) + ' total did not change.');
      m.artifacts = [{ kind: 'segment', id: spec.segmentId }, { kind: 'campaign', id: c.id }];
      m.phase = 'monitoring'; m.status = 'running'; m.replans = 1; m.lastReplanDay = Math.floor(rt / 24);
      m.log.sort(function (x, y) { return x.tick - y.tick; });
      m.progress = { value: 0, target: m.objective.target, forecast: 0, lo: 0, hi: 0 };
      byId[m.id] = m; order.push(m.id);
    })();
    world.missions = { byId: byId, order: order };
    order.forEach(function (id) {
      var mm = byId[id], pr = MC.missions.progressOf(world, mm, world.meta.tick);
      byId[id] = Object.assign({}, mm, { progress: { value: pr.value, target: pr.target, forecast: pr.forecast, lo: pr.lo, hi: pr.hi } });
    });
  }

  function phaseProfiles(st) {
    var w = st.world = skeleton(st.seed);
    makeProfiles(w, st.seed);
    makeSegments(w);
    makeCampaigns(w, st.seed);
    makeContent(w);
    if (MC.history && MC.history.seedReviews) MC.history.seedReviews(w);   // lane K: a few real reviews in the history
  }
  function phaseHistory(st) {
    makeHistory(st.world, st.seed);
    MC.programs.seedHistory(st.world, DAY0);   // lane P: 60 days of derived lifecycle events
    makePrograms(st.world, st.seed);
    if (MC.forms && MC.forms.seed) MC.forms.seed(st.world);   /* P8-C: two sample forms with 30 days of responses */
    if (MC.sites && MC.sites.seed) MC.sites.seed(st.world);   /* P8-E: the sample site with two published versions */
  }
  function phaseScores(st) {
    var w = st.world, F = MC.F;
    // hidden content taste per person (docs/CONSISTENCY.md section 3): derived from the final profile attributes; own rng fork
    if (MC.affinity && MC.affinity.makeTaste) MC.affinity.makeTaste(w, st.seed);
    // c-trs goal: calibrated so the completed sale closed at about 92% of its target
    var conv = 0;
    w.metrics.days.forEach(function (e) { var cd = e.c['c-trs']; if (cd) conv += cd.tot[F.CONV]; });
    var trs = w.campaigns.byId['c-trs'];
    if (conv > 0) {
      var byId = Object.assign({}, w.campaigns.byId);
      byId['c-trs'] = Object.assign({}, trs, { goal: { type: trs.goal.type, target: Math.max(20, Math.round(conv / 0.92 / 5) * 5) } });
      w.campaigns = Object.assign({}, w.campaigns, { byId: byId });
    }
    // propensity fit (60 iterations from zeros on the day -8 snapshot) and day-0 scores
    w._segCols = null; w._segCache = null;
    var coef = MC.models.fitPropensity(w);
    if (coef && coef !== w.modelState.coef) w.modelState.coef = Float64Array.from(coef);
    MC.models.scoreProfiles(w);
    // segment counts at day 0
    var sById = {};
    w.segments.order.forEach(function (id) {
      var s = w.segments.byId[id], r = MC.segments.evaluate(w, s.rule);
      sById[id] = Object.assign({}, s, { count: r.count, countDay: 0, countHist: [r.count] });
    });
    w.segments = { byId: sById, order: w.segments.order.slice() };
    U().bump(w, 'segCounts');
    // hidden truth for variants and paid curves
    Object.keys(w.variants.byId).sort().forEach(function (vid) { w.latent.variants[vid] = MC.sim.latentFor(w, w.variants.byId[vid]); });
    Object.keys((w.content && w.content.blocks.byId) || {}).sort().forEach(function (bid) { w.latent.blocks[bid] = MC.sim.latentForBlock(w, bid); });
    w.campaigns.order.forEach(function (cid) { MC.sim.curvesFor(w, w.campaigns.byId[cid]); });
    // live campaigns enroll at t = 0; today's metrics entry carries their day records
    var today = w.metrics.days[0 - DAY0];
    w.campaigns.order.forEach(function (cid) {
      var c = w.campaigns.byId[cid];
      if (c.status !== 'live') return;
      MC.sim.enroll(w, cid, 0);
      campDay(today, cid);
    });
    makeAgents(w);
    makeMissions(w);
    var rank = {};
    AGENT_FALLBACK.forEach(function (r, k) { rank[r[0]] = k; });
    w.agents.order.sort(function (a, b) { return ((rank[a] === undefined ? 99 : rank[a]) - (rank[b] === undefined ? 99 : rank[b])) || (a < b ? -1 : 1); });
    delete w._gen;
    w._segCache = null;
    U().bump(w, 'profiles', 'metrics', 'enroll');
  }

  var PHASES = [['profiles', phaseProfiles], ['history', phaseHistory], ['scores', phaseScores]];

  // generateSteps(seed) -> { next() -> { done, phase, world? } }: one phase per call; phase names the NEXT phase.
  D.generateSteps = function (seed) {
    var st = { seed: seed === undefined || seed === null ? MC.SEED : seed, world: null }, k = 0;
    return {
      next: function () {
        if (k >= PHASES.length) return { done: true, phase: 'scores', world: st.world };
        PHASES[k][1](st);
        k++;
        if (k >= PHASES.length) return { done: true, phase: 'scores', world: st.world };
        return { done: false, phase: PHASES[k][0] };
      }
    };
  };

  /* ---------------- real workspaces: D.fromSnapshot (docs/BACKEND.md GET /api/snapshot) ----------------
     Builds a world with the SAME schema as the sample world from backend data. Nothing is simulated: latent truths are neutral,
     there are no seeded campaigns, content or goals, and world.meta.real = {workspaceId, sendMode} switches the simulator off
     (js/core/real.js runs the world instead). Deterministic for a given snapshot + opts.
     Snapshot (rows or columns; names are matched loosely, see pick()):
       asOf, cursor, products:[{id,name,category,price}],
       profiles:[{id, name?, emailMasked?, phoneMasked?, region?, state?, createdAt, consent:{email,sms,push,ads}, unsub:{email,sms,push},
                  attrs:{age?}, orders:{count,spend,aov,firstDay,lastDay,topCategory}, events:{<type>:count}}],
       revenueByDay:[{day:'YYYY-MM-DD', revenue, orders}]
     opts: {workspaceId, name, sendMode, seedCount, anchorYmd (day 0), tz, seed} */
  var US_REGION = { WA: 0, OR: 0, ID: 0, CA: 1, NV: 1, AZ: 1, UT: 1, CO: 2, MT: 2, WY: 2, NM: 2, IL: 3, MN: 3, MI: 3, WI: 3, OH: 3, IN: 3, IA: 3, MO: 3, KS: 3, NE: 3, ND: 3, SD: 3,
    TX: 4, GA: 4, NC: 4, TN: 4, FL: 4, AL: 4, SC: 4, VA: 4, LA: 4, MS: 4, AR: 4, OK: 4, KY: 4, WV: 4, NY: 5, MA: 5, VT: 5, PA: 5, ME: 5, NH: 5, CT: 5, RI: 5, NJ: 5, DE: 5, MD: 5, DC: 5, AK: 0, HI: 1 };
  function pick(o, names, d) {
    if (!o) return d;
    for (var i = 0; i < names.length; i++) { var v = o[names[i]]; if (v !== undefined && v !== null) return v; }
    return d;
  }
  function num(v, d) { v = +v; return isFinite(v) ? v : d; }
  function ymdOf(v, tz) {
    if (v === undefined || v === null || v === '') return null;
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
    var t = typeof v === 'number' ? v : Date.parse(v);
    if (!isFinite(t)) return null;
    if (tz && tz !== 'UTC') {
      try {
        var parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
        if (/^\d{4}-\d{2}-\d{2}$/.test(parts)) return parts;
      } catch (e) { /* unknown zone: UTC */ }
    }
    return new Date(t).toISOString().slice(0, 10);
  }
  D.ymdOf = ymdOf;
  // Joins the columnar pages of GET /api/snapshot into one row-based snapshot for fromSnapshot.
  D.joinSnapshotPages = function (pages) {
    var out = { profiles: [], revenueByDay: [], products: [], categories: [], asOf: null, cursor: null, workspace: null, senders: [] };
    (pages || []).forEach(function (pg) {
      if (!pg) return;
      if (pg.workspace) out.workspace = pg.workspace;
      if (pg.senders) out.senders = pg.senders;
      if (pg.dailyRevenue) out.revenueByDay = pg.dailyRevenue;
      if (pg.products) out.products = pg.products;
      if (pg.categories) out.categories = pg.categories;
      if (pg.outcomesCursor !== undefined && pg.outcomesCursor !== null) out.cursor = pg.outcomesCursor;
      if (pg.asOf) out.asOf = pg.asOf;
      var P = pg.profiles || {}, O = pg.orders || {}, EV = pg.events || {}, ids = P.id || [], types = EV.types || [];
      for (var i = 0; i < ids.length; i++) {
        var ev = {};
        types.forEach(function (t) { var c = EV.counts && EV.counts[t] ? EV.counts[t][i] : 0; if (c) ev[t] = c; });
        out.profiles.push({ id: ids[i], name: (P.name || [])[i], emailMasked: (P.emailMasked || [])[i], phoneMasked: (P.phoneMasked || [])[i],
          region: (P.region || [])[i], createdAt: (P.createdAt || [])[i], attrs: (P.attrs || [])[i] || {},
          consent: { email: P.consent && P.consent.email ? P.consent.email[i] : 0, sms: P.consent && P.consent.sms ? P.consent.sms[i] : 0 },
          unsub: { email: P.unsub && P.unsub.email ? P.unsub.email[i] : 0, sms: P.unsub && P.unsub.sms ? P.unsub.sms[i] : 0 },
          orders: { count: (O.count || [])[i] || 0, spend: (O.spend || [])[i] || 0, aov: (O.aov || [])[i] || 0, firstDay: (O.firstDay || [])[i],
            lastDay: (O.lastDay || [])[i], topCategory: (O.topCategory || [])[i] }, events: ev });
      }
    });
    return out;
  };
  function rowsOf(x) {
    if (Array.isArray(x)) return x;
    if (!x || typeof x !== 'object') return [];
    var keys = Object.keys(x).filter(function (k) { return Array.isArray(x[k]); });
    if (!keys.length) return [];
    var n = x[keys[0]].length, out = [];
    for (var i = 0; i < n; i++) { var o = {}; keys.forEach(function (k) { o[k] = x[k][i]; }); out.push(o); }
    return out;
  }
  function titleCase(s) { s = String(s || '').replace(/[-_]+/g, ' ').trim(); return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function slug(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40); }
  var SAMPLE_TAXONOMY = null;
  // Restores the sample taxonomy (used when a page goes back to the sample workspace).
  D.resetTaxonomy = function () {
    if (!SAMPLE_TAXONOMY) return;
    D.CATEGORIES.length = 0; SAMPLE_TAXONOMY.cats.forEach(function (c) { D.CATEGORIES.push(c); });
    D.PRODUCTS.length = 0; SAMPLE_TAXONOMY.prods.forEach(function (p) { D.PRODUCTS.push(p); });
  };
  var REAL_SEGMENTS = [
    { id: 's-buyers30', name: 'Bought in the last 30 days', rule: { op: 'all', items: [C('lastOrderDays', 'lte', 30)] } },
    { id: 's-lapsed', name: 'Lapsed customers (120+ days)', rule: { op: 'all', items: [C('orders', 'gte', 1), C('lastOrderDays', 'gt', 120)] } },
    { id: 's-repeat', name: 'Repeat customers', rule: { op: 'all', items: [C('orders', 'gte', 2)] } },
    { id: 's-new', name: 'New customers (90 days)', rule: { op: 'all', items: [C('tenureDays', 'lt', 90)] } },
    { id: 's-email', name: 'Can receive email', rule: { op: 'all', items: [C('canEmail', 'is', true)] } }
  ];

  D.fromSnapshot = function (snap, opts) {
    snap = snap || {}; opts = opts || {};
    var T = MC.time, tz = opts.tz || null;
    if (!SAMPLE_TAXONOMY) SAMPLE_TAXONOMY = { cats: D.CATEGORIES.slice(), prods: D.PRODUCTS.slice() };
    var rows = rowsOf(snap.profiles).slice(0, 50000), n = rows.length;
    var asOf = pick(snap, ['asOf', 'as_of', 'generatedAt', 'generated_at'], null);
    var anchor = opts.anchorYmd || ymdOf(asOf, tz) || '2026-11-07';
    // The display calendar stays the internal one (day 0 = 2026-11-07), so every date label agrees with the sim* helpers; a real
    // workspace simply starts on its own day (anchor), which is sim day D0.
    var D0 = T.simDayOfYmd(anchor);
    if (D0 === null) { anchor = '2026-11-07'; D0 = 0; }
    T.anchorDisplay('2026-11-07', 0);
    function dayOf(v) { var y = ymdOf(v, tz); if (!y) return null; return T.simDayOfYmd(y); }

    // taxonomy: up to five categories (the columns the world has room for), products as seen
    var catCount = {}, prodRows = rowsOf(snap.products);
    prodRows.forEach(function (p) { var c = pick(p, ['category', 'cat'], null); if (c) catCount[slug(c)] = (catCount[slug(c)] || 0) + (num(p.orders, 0) || 1); });
    rows.forEach(function (r) { var o = pick(r, ['orders'], null) || r, c = pick(o, ['topCategory', 'top_category'], null); if (c) catCount[slug(c)] = (catCount[slug(c)] || 0) + 3; });
    var catIds = Object.keys(catCount).sort(function (a, b) { return (catCount[b] - catCount[a]) || (a < b ? -1 : 1); }).slice(0, 5);
    var catLabel = {};
    prodRows.forEach(function (p) { var c = pick(p, ['category', 'cat'], null); if (c) catLabel[slug(c)] = titleCase(c); });
    rows.forEach(function (r) { var o = pick(r, ['orders'], null) || r, c = pick(o, ['topCategory', 'top_category'], null); if (c && !catLabel[slug(c)]) catLabel[slug(c)] = titleCase(c); });
    if (!catIds.length) catIds = ['general'];
    D.CATEGORIES.length = 0;
    catIds.forEach(function (id) { D.CATEGORIES.push({ id: id, label: catLabel[id] || titleCase(id) }); });
    D.PRODUCTS.length = 0;
    prodRows.slice(0, 200).forEach(function (p) {
      var cs = slug(pick(p, ['category', 'cat'], '')), ci = catIds.indexOf(cs);
      D.PRODUCTS.push({ id: String(pick(p, ['id', 'sku'], slug(pick(p, ['name', 'title'], '')) || 'p' + D.PRODUCTS.length)), name: String(pick(p, ['name', 'title'], 'Product')), cat: catIds[ci >= 0 ? ci : 0],
        price: Math.max(1, num(pick(p, ['price'], 0), 0)) || 50, margin: num(pick(p, ['margin'], 0.5), 0.5) });
    });
    // every category needs a top product for the simulator-free helpers that read the catalog
    catIds.forEach(function (id) {
      if (!D.PRODUCTS.some(function (p) { return p.cat === id; })) D.PRODUCTS.push({ id: 'p-' + id, name: catLabel[id] || titleCase(id), cat: id, price: 50, margin: 0.5 });
    });

    var w = skeleton(opts.seed === undefined ? 'real' : opts.seed);
    w.meta = Object.assign({}, w.meta, { tick: T.tickOf(D0, 0), tenant: opts.name || 'Your workspace', sample: false, seedTarget: 0, monthGoal: {},
      real: { workspaceId: opts.workspaceId || null, sendMode: opts.sendMode || 'test', seedCount: opts.seedCount | 0, anchorYmd: anchor, today: D0, tz: tz, asOf: asOf || null, cursor: pick(snap, ['cursor'], null) } });
    var P = {
      n: n, id: new Array(n), name: new Array(n), state: new Uint8Array(n), region: new Uint8Array(n), age: new Uint8Array(n),
      tenure: new Int16Array(n), tier: new Uint8Array(n), cat: new Uint8Array(n), aff: new Float32Array(n * 5),
      orders: new Uint16Array(n), spend: new Float32Array(n), aov: new Float32Array(n), lastOrder: new Int16Array(n),
      visits30: new Uint8Array(n), consent: new Uint8Array(n), unsub: new Uint8Array(n), fatigue: new Float32Array(n),
      sent7: new Uint8Array(n * 21), supUntil: new Int32Array(n * 3), eng: new Uint16Array(n * 9), openHr: new Uint8Array(n * 24),
      touchC: new Int16Array(n * 8), touchCh: new Uint8Array(n * 8), touchT: new Int32Array(n * 8), tPtr: new Uint8Array(n),
      prop: new Float32Array(n), churn: new Float32Array(n), ltv: new Float32Array(n), bestCh: new Uint8Array(n), bestHr: new Uint8Array(n)
    };
    P.touchC.fill(-1);
    var stateIdx = {}; D.STATES.forEach(function (s, k) { stateIdx[s] = k; });
    var regionFirst = []; D.REGIONS.forEach(function (r) { regionFirst.push(r.states[0]); });
    var BIT = [1, 2, 4], CHK = ['email', 'sms', 'push'], i, k;
    for (i = 0; i < n; i++) {
      var r = rows[i], o = pick(r, ['orders'], null);
      if (!o || typeof o !== 'object') o = r;
      P.id[i] = String(pick(r, ['id', 'profileId', 'profile_id'], 'P-' + i));
      var masked = pick(r, ['emailMasked', 'email_masked', 'maskedEmail'], '') || pick(r, ['phoneMasked', 'phone_masked'], '');
      P.name[i] = String(pick(r, ['name', 'displayName'], '') || masked || P.id[i]).slice(0, 60);
      var st = String(pick(r, ['state', 'region'], '') || '').toUpperCase();
      var attrs = pick(r, ['attrs'], {}) || {};
      if (!st) st = String(pick(attrs, ['state', 'region'], '') || '').toUpperCase();
      var rg = US_REGION[st] !== undefined ? US_REGION[st] : 0;
      P.region[i] = rg;
      P.state[i] = stateIdx[st] !== undefined ? stateIdx[st] : stateIdx[regionFirst[rg]];
      P.age[i] = Math.max(0, Math.min(99, num(pick(attrs, ['age'], 0), 0)));
      var created = dayOf(pick(r, ['createdAt', 'created_at'], null));
      P.tenure[i] = created === null ? 0 : Math.max(0, Math.min(3000, D0 - created));
      var cons = pick(r, ['consent'], {}) || {}, uns = pick(r, ['unsub', 'unsubscribed'], {}) || {}, c = 0, u = 0;
      for (k = 0; k < 3; k++) { if (cons[CHK[k]] === true || cons[CHK[k]] === 1) c |= BIT[k]; if (uns[CHK[k]] === true || uns[CHK[k]] === 1) u |= BIT[k]; }
      if (cons.ads === true || cons.ads === 1) c |= 8;
      P.consent[i] = c; P.unsub[i] = u;
      var cnt = Math.max(0, Math.min(65535, num(pick(o, ['count', 'orders', 'orderCount', 'order_count'], 0), 0)));
      var spend = Math.max(0, num(pick(o, ['spend', 'total', 'totalSpend', 'total_spend'], 0), 0));
      P.orders[i] = cnt; P.spend[i] = spend;
      P.aov[i] = cnt > 0 ? num(pick(o, ['aov'], spend / cnt), spend / cnt) : 0;
      var ld = cnt > 0 ? dayOf(pick(o, ['lastDay', 'last_day', 'lastOrderAt', 'last_order_at', 'lastOrder'], null)) : null;
      P.lastOrder[i] = ld === null ? D.NEVER : Math.max(-3000, Math.min(32000, ld));
      var tc = slug(pick(o, ['topCategory', 'top_category'], '')), ci = catIds.indexOf(tc);
      P.cat[i] = ci >= 0 ? ci : 0;
      if (ci >= 0) P.aff[i * 5 + ci] = 0.6;
      P.tier[i] = spend >= TIER_SPEND[2] ? 3 : (spend >= TIER_SPEND[1] ? 2 : (spend >= TIER_SPEND[0] ? 1 : 0));
      var ev = pick(r, ['events'], {}) || {}, visits = 0;
      Object.keys(ev).forEach(function (t) {
        var key = t.toLowerCase(), v = num(ev[t], 0);
        if (/view|visit|session/.test(key)) visits += v;
        for (var q = 0; q < 3; q++) {
          if (key.indexOf(CHK[q]) < 0) continue;
          if (/sent|deliver/.test(key)) P.eng[i * 9 + q * 3] = Math.min(65535, P.eng[i * 9 + q * 3] + v);
          else if (/open/.test(key)) P.eng[i * 9 + q * 3 + 1] = Math.min(65535, P.eng[i * 9 + q * 3 + 1] + v);
          else if (/click/.test(key)) P.eng[i * 9 + q * 3 + 2] = Math.min(65535, P.eng[i * 9 + q * 3 + 2] + v);
        }
      });
      P.visits30[i] = Math.min(255, Math.round(visits / 2));
    }
    w.profiles = P;
    var NA = (MC.affinity && MC.affinity.ANGLES && MC.affinity.ANGLES.length) || 5;
    w.latent = { profiles: { p0: new Float32Array(n), eng: new Float32Array(n), cf: new Float32Array(n * 5).fill(1), ph: new Uint8Array(n).fill(19),
      priceSens: new Float32Array(n).fill(0.5), taste: new Float32Array(n * NA).fill(1) }, variants: {}, curves: {}, blocks: {} };
    // 60 days (and any days since) of daily results from the backend
    var days = w.metrics.days, F = MC.F, last = D0;
    for (var d = DAY0; d <= D0; d++) days.push({ day: d, tot: newFact(), org: newFact(), c: {} });
    rowsOf(snap.revenueByDay || snap.revenue_by_day || snap.dailyRevenue).forEach(function (e) {
      var dd = dayOf(pick(e, ['day', 'date'], null));
      if (dd === null || dd < DAY0) return;
      while (days.length <= dd - DAY0) { days.push({ day: DAY0 + days.length, tot: newFact(), org: newFact(), c: {} }); }
      var en = days[dd - DAY0], rv = num(pick(e, ['revenue', 'rev'], 0), 0), oc = num(pick(e, ['orders', 'conversions'], 0), 0);
      en.tot[F.REV] += rv; en.org[F.REV] += rv; en.tot[F.CONV] += oc; en.org[F.CONV] += oc;
      if (dd > last) last = dd;
    });
    makeRealSegments(w);
    w.modelState = { coef: new Float64Array(8), snap: null, snapDay: D0 - 8 };
    if (n > 0) {
      w._segCols = null; w._segCache = null;
      w.modelState.snap = MC.models.featureMatrix(w, D0 - 8);
      var coef = MC.models.fitPropensity(w);
      if (coef && coef !== w.modelState.coef) w.modelState.coef = Float64Array.from(coef);
      MC.models.scoreProfiles(w);
      var sById = {};
      w.segments.order.forEach(function (id) {
        var sg = w.segments.byId[id], rr = MC.segments.evaluate(w, sg.rule);
        sById[id] = Object.assign({}, sg, { count: rr.count, countDay: D0, countHist: [rr.count] });
      });
      w.segments = { byId: sById, order: w.segments.order.slice() };
    }
    w.real = { outbox: [], refs: {}, seen: {}, sentTotals: {}, nextOb: 0, asOf: asOf ? Date.parse(asOf) || 0 : 0 };
    // A connected workspace starts with the recommended daily caps and quiet hours in each person's own time zone.
    if (MC.guardrails && MC.guardrails.CAPS_RECOMMENDED) w.guardrails = Object.assign({}, w.guardrails, { caps: Object.assign({}, MC.guardrails.CAPS_RECOMMENDED) });
    // Phase 5 lane J: a real workspace starts with no approved claims (the sample's belong to the sample); the brand book adds them.
    w.guardrails = Object.assign({}, w.guardrails, { brand: Object.assign({}, w.guardrails.brand, { claims: [] }) });
    MC.util.bump(w, 'profiles', 'metrics', 'enroll', 'segCounts');
    return w;
  };
  function makeRealSegments(world) {
    var byId = {}, order = [];
    REAL_SEGMENTS.forEach(function (s) {
      byId[s.id] = { id: s.id, name: s.name, rule: clone(s.rule), author: 'user', createdTick: -24, ver: 1, count: 0, countDay: 0, countHist: [], updatedBy: 'user', updatedTick: -24 };
      order.push(s.id);
    });
    world.segments = { byId: byId, order: order };
  }

  // generate(seed) -> World at tick 0 (no tick processed, no agent run).
  D.generate = function (seed) {
    var it = D.generateSteps(seed), r = null, guard = 0;
    do { r = it.next(); } while (!r.done && ++guard < 10);
    return r.world;
  };
})();
