/* Marketing Cloud - MC.sim: the hourly simulation step for the Fernway Outfitters sample
   world (synthetic data). Journey engine for owned channels, paid-media response curves, organic
   orders, attribution, the day roll, go-live enrollment and the hidden "latent truth" that agents
   never see. Columnar data is mutated in place and followed by a rev bump; entity changes go
   through MC.catalog.apply with origin 'sim'. Every random draw comes from a keyed MC.rng fork. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var SIM = MC.sim = MC.sim || {};
  var LG = MC.ledger;   // Phase 6 M1: per-person history; js/core/ledger.js loads before this file
  var ledgerCtx = null;   // the world and campaign index a journey exit is recorded against (set where the journey runs)

  var assign = Object.assign;

  /* ======================= constants (§5.2, §10.7) ======================= */
  var CONST = {
    pd: { email: 0.985, sms: 0.97, push: 0.93 },             // delivery probability
    a: { email: -1.25, push: -2.1 },                          // open intercepts
    smsOpen: 0.92,                                            // sms "open" (read) probability
    b: { email: -2.0, sms: -2.6, push: -2.3 },                // click-given-open intercepts
    engW: 1.4, hourW: 0.9, fatW: 0.35, affW: 0.6, cfW: 0.4,
    convBase: -2.6, convP0: 0.9, priceSensW: 0.5, convMax: 0.95,
    unsubBase: 0.0012, unsubFat: 1.6,
    unitCost: { email: 0.03, sms: 0.045, push: 0.01 },
    offerLift: { none: 0, freeship: 0.15, pct15: 0.30, pct25: 0.45, gift: 0.10 },
    discount: { none: 0, freeship: 0, pct15: 0.15, pct25: 0.25, gift: 0 },
    revSd: 0.35,
    seasonWeekend: 0.08, seasonPeak: 0.55, seasonPeakDay: 20, seasonWidth: 6,
    fatigueDecay: 0.8, hoursDecay: 0.9,
    capCampaign: 600, capGlobal: 1500, maxTransitions: 16,
    sendWindow: 3, ctlSendHour: 10,
    cpm: { social: 9, web: 6 }, ctrPaid: { social: 0.008, web: 0.004 },
    roas: { social: [2.2, 3.8], web: [1.6, 3.2] }, curveB: [0.6, 1.6],
    organic: { base: -5.9, p0: 0.9, aff: 0.6, recency: -0.004 },
    visits: { base: 0.05, eng: 0.15 },
    attrWindow: 168, reactDays: 120,
    latentSd: 0.25, latentW: 0.8,
    affFloor: 0.02, cfFloor: 0.05
  };
  SIM.CONST = CONST;

  var HOUR_SHAPE = (function () {
    var w = [1, 1, 1, 1, 1, 2, 3, 4, 5, 5, 5, 6, 6, 5, 5, 5, 6, 7, 8, 8, 7, 5, 3, 2];
    var a = new Float64Array(24);
    for (var i = 0; i < 24; i++) a[i] = w[i] / 102;
    return a;
  })();
  SIM.HOUR_SHAPE = HOUR_SHAPE;
  var HOUR_CUM = (function () { var a = new Float64Array(25); for (var i = 0; i < 24; i++) a[i + 1] = a[i] + HOUR_SHAPE[i]; return a; })();

  /* ======================= small helpers ======================= */
  function U() { return MC.util; }
  function T() { return MC.time; }
  function F() { return MC.F; }
  function CH() { return MC.CH; }
  function sig(x) { return 1 / (1 + Math.exp(-x)); }
  function sortedKeys(o) { return Object.keys(o || {}).sort(); }
  function NEVER() { return (MC.data && typeof MC.data.NEVER === 'number') ? MC.data.NEVER : -9999; }
  function newFact() { return new Float64Array(10); }
  function seedOf(world) { return world.meta.seed; }
  function camp(world, id) { return world.campaigns && world.campaigns.byId[id]; }

  function dcirc(a, b) { var d = Math.abs(a - b) % 24; return Math.min(d, 24 - d); }

  SIM.season = function (d) {
    var dw = T().dowOfDay(d);
    var weekend = (dw === 0 || dw === 6) ? 1 : 0;
    var x = d - CONST.seasonPeakDay;
    return 1 + CONST.seasonWeekend * weekend + CONST.seasonPeak * Math.exp(-(x * x) / CONST.seasonWidth);
  };

  // Product lookup per catalog object: price, category index, top product per category, mean price.
  var prodCache = typeof WeakMap === 'function' ? new WeakMap() : null;
  function prodInfo(world) {
    var cat = world.catalog || { categories: [], products: [] };
    if (prodCache && prodCache.has(cat)) return prodCache.get(cat);
    var cats = cat.categories || [];
    var catIdx = {};
    cats.forEach(function (c, i) { catIdx[typeof c === 'string' ? c : c.id] = i; });
    var byId = {}, top = [], sum = 0, n = 0;
    (cat.products || []).forEach(function (p) {
      var ci = typeof p.cat === 'number' ? p.cat : (catIdx[p.cat] !== undefined ? catIdx[p.cat] : 0);
      var price = +p.price || 0;
      byId[p.id] = { id: p.id, price: price, ci: ci };
      if (top[ci] === undefined) top[ci] = p.id;
      sum += price; n++;
    });
    var info = { byId: byId, top: top, mean: n ? sum / n : 100, nCat: Math.max(1, cats.length || 5) };
    if (prodCache) prodCache.set(cat, info);
    return info;
  }
  SIM._prodInfo = prodInfo;

  function topProductOf(world, i) {
    var pi = prodInfo(world);
    var c = world.profiles.cat ? world.profiles.cat[i] : 0;
    var id = pi.top[c] !== undefined ? pi.top[c] : pi.top[0];
    return id !== undefined ? pi.byId[id] : null;
  }
  // product = variant.productId || campaign.productFocus || top product of the profile's top category
  function productFor(world, v, c, i) {
    var pi = prodInfo(world);
    var id = (v && v.productId) || (c && c.productFocus) || null;
    if (id && pi.byId[id]) return pi.byId[id];
    return topProductOf(world, i) || { id: null, price: pi.mean, ci: 0 };
  }

  // Copy features per variant object (spam term); cached by object identity (entities are immutable).
  var featCache = typeof WeakMap === 'function' ? new WeakMap() : null;
  function spamOf(v) {
    if (featCache && featCache.has(v)) return featCache.get(v);
    var s = 0;
    try {
      if (MC.copy && typeof MC.copy.features === 'function') {
        var f = MC.copy.features(v) || {};
        s = 0.6 * (f.caps ? 1 : 0) + 0.3 * (f.urgency ? 1 : 0);
      }
    } catch (e) { s = 0; }
    if (featCache) featCache.set(v, s);
    return s;
  }

  function latentOf(world, v) {
    var L = world.latent && world.latent.variants && world.latent.variants[v.id];
    if (L) return L;
    L = SIM.latentFor(world, v);
    if (world.latent) {
      if (!world.latent.variants) world.latent.variants = {};
      world.latent.variants[v.id] = L;
    }
    return L;
  }

  /* ======================= latent truth ======================= */
  // qo/qc from the copy model plus seeded noise; qv is pure noise. Same fork for every recompute.
  SIM.latentFor = function (world, variant) {
    var rng = MC.rng.fork(seedOf(world), 'variant', variant.id);
    var eo = rng.normal(0, CONST.latentSd), ec = rng.normal(0, CONST.latentSd), ev = rng.normal(0, CONST.latentSd);
    var qo = eo, qc = ec;
    try {
      if (MC.copy && typeof MC.copy.score === 'function') {
        var s = MC.copy.score(variant) || {};
        var B = MC.copy.BANK_STATS || { meanO: 0, meanC: 0 };
        if (isFinite(s.logitO)) qo = CONST.latentW * (s.logitO - (B.meanO || 0)) + eo;
        if (isFinite(s.logitC)) qc = CONST.latentW * (s.logitC - (B.meanC || 0)) + ec;
      }
    } catch (e) { /* noise only */ }
    return { qo: qo, qc: qc, qv: ev };
  };

  /* ======================= content blocks: latent effects (docs/CONTENT.md "Simulation truth") =======================
     Each block has seeded noise (world.latent.blocks[id]) and an effect that depends on its angle tag, the channel, the day
     (urgency pays only near a real deadline; gifting rises after Dec 1) and how many times the same person has already been
     sent it (reuse fatigue). A variant's quality is its text-model quality (qo, qc, qv) plus the sum of its pinned blocks'
     effects, so editing a block never changes a live variant's sends until it is published again. No extra random draws. */
  var KIND_W = {
    headline: { o: 1.0, c: 0.6, v: 0.2 }, body: { o: 0.3, c: 0.6, v: 0.2 }, offer: { o: 0.1, c: 0.5, v: 0.6 }, cta: { o: 0, c: 0.7, v: 0.1 },
    image: { o: 0.25, c: 0.5, v: 0.1 }, product: { o: 0, c: 0.3, v: 0.4 }, claim: { o: 0, c: 0.1, v: 0.4 }, signoff: { o: 0, c: 0, v: 0.05 }
  };
  var ANGLE_K = { headline: 1, body: 0.5 };                                    // only wording carries an angle
  var HALF_LIFE = { headline: 2, body: 3, offer: 6, cta: 5, image: 3, product: 8, claim: 10, signoff: 20 };   // exposures
  var TIRED_MAX = { headline: 0.35, body: 0.2, offer: 0.1, cta: 0.1, image: 0.25, product: 0.05, claim: 0.05, signoff: 0.02 };
  var BLOCK_SD = 0.10, GIFT_DAY = 24, URGENCY_WINDOW = 6;                      // Dec 1 is sim day 24
  var ANGLE_BASE = {   // [open, click, convert] logit effect by channel (sms opens are fixed, so only clicks move there)
    'trail-season': { email: [0.34, 0.26, 0.05], push: [0.30, 0.22, 0.04], sms: [0, 0.03, 0], social: [0, 0.12, 0], web: [0, 0.10, 0] },
    warmth: { email: [0.10, 0.10, 0.08], push: [0.05, 0.05, 0.04], sms: [0, 0.12, 0.08], social: [0, 0.08, 0.04], web: [0, 0.08, 0.04] },
    utility: { email: [0.06, 0.08, 0.03], push: [0.04, 0.06, 0.02], sms: [0, 0.06, 0.03], social: [0, 0.05, 0], web: [0, 0.05, 0] }
  };
  var GIFT_GAIN = { email: [0.32, 0.28, 0.30], push: [0.28, 0.24, 0.25], sms: [0, 0.30, 0.30], social: [0, 0.20, 0.12], web: [0, 0.20, 0.12] };
  var GIFT_OFF = [-0.10, -0.08, -0.04];
  var URG_BASE = { email: [-0.06, -0.04, 0], push: [-0.06, -0.04, 0], sms: [0, -0.02, 0], social: [0, -0.02, 0], web: [0, -0.02, 0] };
  var URG_GAIN = { email: [0.45, 0.30, 0.10], push: [0.40, 0.28, 0.10], sms: [0, 0.12, 0.08], social: [0, 0.20, 0.05], web: [0, 0.20, 0.05] };
  var URG_NO_DEADLINE = [-0.15, -0.12, -0.05];   // urgency with nothing behind it reads as pressure
  var ZERO3 = [0, 0, 0];
  var GTAB = {};   // fatigue retention by kind: 0.5^(exposures / half-life)
  Object.keys(HALF_LIFE).forEach(function (k) { var a = []; for (var n = 0; n < 16; n++) a.push(Math.pow(0.5, n / HALF_LIFE[k])); GTAB[k] = a; });

  function clamp01(x) { return x < 0 ? 0 : (x > 1 ? 1 : x); }
  // Angle effect [o, c, v] on a channel on sim day d; daysLeft is null when the campaign has no real deadline.
  function angleFx(angle, ch, d, daysLeft) {
    if (angle === 'urgency') {
      if (daysLeft === null) return URG_NO_DEADLINE;
      var r = clamp01(1 - daysLeft / URGENCY_WINDOW), b = URG_BASE[ch] || ZERO3, g = URG_GAIN[ch] || ZERO3;
      return [b[0] + g[0] * r, b[1] + g[1] * r, b[2] + g[2] * r];
    }
    if (angle === 'gifting') {
      var ramp = clamp01((d - GIFT_DAY + 1) / 10), gg = GIFT_GAIN[ch] || ZERO3;
      return [GIFT_OFF[0] * (1 - ramp) + gg[0] * ramp, GIFT_OFF[1] * (1 - ramp) + gg[1] * ramp, GIFT_OFF[2] * (1 - ramp) + gg[2] * ramp];
    }
    var t = ANGLE_BASE[angle];
    return (t && t[ch]) || ZERO3;
  }
  SIM.angleFx = angleFx;

  // The block's seeded noise (its own hidden truth); same fork every time.
  SIM.latentForBlock = function (world, block) {
    var id = typeof block === 'string' ? block : block.id;
    var rng = MC.rng.fork(seedOf(world), 'block', id);
    return { o: rng.normal(0, BLOCK_SD), c: rng.normal(0, BLOCK_SD), v: rng.normal(0, BLOCK_SD) };
  };
  function blockNoise(world, id) {
    var L = world.latent || (world.latent = { profiles: null, variants: {}, curves: {} });
    var B = L.blocks || (L.blocks = {});
    return B[id] || (B[id] = SIM.latentForBlock(world, id));
  }
  // A pinned block's effect on a channel on a day, split into the part that is the block's own quality (noise: n) and the
  // wording's angle part (a), which is scaled by each person's taste for that angle (see MC.affinity).
  // Taste sensitivity per channel [open, click, convert]: how far one unit of taste above (below) average moves an angle's effect on that
  // channel. Block effect for person i = noise + angle effect + sensitivity x (taste_i - 1); taste has mean 1, so averages are unchanged.
  var TASTE_SENS = { email: [0.60, 0.40, 0.10], push: [0.52, 0.36, 0.08], sms: [0, 0.20, 0.08], social: [0, 0.16, 0.04], web: [0, 0.16, 0.04] };
  function tasteScale(angle, d, daysLeft) {   // taste only matters while the angle is in play: gifting after Dec 1, urgency near a real deadline
    if (angle === 'gifting') return clamp01((d - GIFT_DAY + 1) / 10);
    if (angle === 'urgency') return daysLeft === null ? 0.3 : 0.3 + 0.7 * clamp01(1 - daysLeft / URGENCY_WINDOW);
    return 1;
  }
  SIM.blockParts = function (world, blockId, ver, ch, d, daysLeft) {
    var C = world.content, blk = C && C.blocks.byId[blockId];
    if (!blk) return { n: ZERO3, a: ZERO3, dev: ZERO3, angle: -1 };
    var tags = (MC.content ? MC.content.blockAt(blk, ver) : blk).tags || {}, W = KIND_W[blk.kind] || KIND_W.signoff;
    var N = blockNoise(world, blockId), ak = ANGLE_K[blk.kind] || 0, af = ak ? angleFx(tags.angle, ch, d, daysLeft) : ZERO3;
    var ai = ak ? (MC.affinity ? MC.affinity.angleIndex(tags.angle) : -1) : -1;
    var ts = ak ? tasteScale(tags.angle, d, daysLeft) : 0, sn = TASTE_SENS[ch] || ZERO3;
    return { n: [W.o * N.o, W.c * N.c, W.v * N.v], a: [W.o * ak * af[0], W.c * ak * af[1], W.v * ak * af[2]],
      dev: [W.o * ak * ts * sn[0], W.c * ak * ts * sn[1], W.v * ak * ts * sn[2]], angle: ai };
  };
  // Static [o, c, v] effect of one pinned block for a channel on a day (no fatigue, average taste): what a typical person sees.
  SIM.blockEffect = function (world, blockId, ver, ch, d, daysLeft) {
    var p = SIM.blockParts(world, blockId, ver, ch, d, daysLeft);
    return [p.n[0] + p.a[0], p.n[1] + p.a[1], p.n[2] + p.a[2]];
  };

  function expOf(world, id) {
    var C = world.content, n = world.profiles.n;
    var E = C.exp || (C.exp = {});
    return E[id] && E[id].length === n ? E[id] : (E[id] = new Uint8Array(n));
  }
  // Send plan for a content-linked variant on a day: block effects and ledger rows, cached per variant per day.
  function contentPlan(world, v, d, owned) {
    var C = world.content;
    if (!C || !v.blocks || !v.blocks.length) return null;
    var cache = world._cplan || (world._cplan = { day: null, byV: {} });
    if (cache.day !== d) { cache.day = d; cache.byV = {}; }
    var pl = cache.byV[v.id];
    if (pl && pl.v === v) return pl;
    var c = camp(world, v.campaignId), ch = v.channel, dl = null;
    if (c && ((c.offer && c.offer !== 'none') || (c.eventDay !== undefined && c.eventDay !== null))) dl = c.endTick;
    var daysLeft = dl === null ? null : Math.max(0, (dl - (d * 24 + 12)) / 24);
    pl = { v: v, ch: ch, n: 0, ids: [], eo: [], ec: [], ev: [], ao: [], ac: [], av: [], do: [], dc: [], dv: [], ai: [], to: [], tc: [], tv: [], g: [], exp: [], ki: [], perf: [], fat: [], sumC: 0, pa: -1 };
    var P = C.perf || (C.perf = {}), day = owned ? (P[d] || (P[d] = {})) : null, F = C.fat || (C.fat = {});
    v.blocks.forEach(function (b) {
      var blk = C.blocks.byId[b.id];
      if (!blk) return;
      var bp = SIM.blockParts(world, b.id, b.ver, ch, d, daysLeft), W = KIND_W[blk.kind] || KIND_W.signoff, T = TIRED_MAX[blk.kind] || 0;
      var fx = [bp.n[0] + bp.a[0], bp.n[1] + bp.a[1], bp.n[2] + bp.a[2]];
      pl.ids.push(b.id); pl.eo.push(bp.n[0]); pl.ec.push(bp.n[1]); pl.ev.push(bp.n[2]);
      pl.ao.push(bp.a[0]); pl.ac.push(bp.a[1]); pl.av.push(bp.a[2]); pl.do.push(bp.dev[0]); pl.dc.push(bp.dev[1]); pl.dv.push(bp.dev[2]); pl.ai.push(bp.angle);
      if (pl.pa < 0 && bp.angle >= 0 && blk.kind === 'headline') pl.pa = bp.angle;
      
      pl.to.push(T * W.o); pl.tc.push(T * W.c); pl.tv.push(T * W.v);
      pl.g.push(GTAB[blk.kind] || GTAB.signoff); pl.exp.push(null); pl.ki.push(0); pl.sumC += fx[1];
      if (owned) {
        var pb = day[b.id] || (day[b.id] = {});
        pl.perf.push(pb[ch] || (pb[ch] = [0, 0, 0, 0, 0, 0]));
        var fb = F[b.id] || (F[b.id] = {});
        pl.fat.push(fb[ch] || (fb[ch] = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]));
      }
    });
    pl.n = pl.ids.length;
    if (pl.pa < 0) for (var q = 0; q < pl.n; q++) if (pl.ai[q] >= 0) { pl.pa = pl.ai[q]; break; }   // wording without a headline angle: the body's
    cache.byV[v.id] = pl;
    return pl;
  }
  // Logit shifts for profile i: each block's effect decays with the exposures that person has had, plus a tiredness penalty.
  function planFx(world, pl, i, out) {
    var dO = 0, dC = 0, dV = 0, L = world.latent && world.latent.profiles, taste = L && L.taste && L.taste.length === world.profiles.n * 5 ? L.taste : null;
    if (!taste && L && MC.affinity) taste = MC.affinity.tasteOf(world);
    for (var j = 0; j < pl.n; j++) {
      var a = pl.exp[j] || (pl.exp[j] = expOf(world, pl.ids[j])), k = a[i];
      pl.ki[j] = k > 5 ? 5 : k;
      var g = pl.g[j][k > 15 ? 15 : k], h = 1 - g, m = (taste && pl.ai[j] >= 0) ? taste[i * 5 + pl.ai[j]] - 1 : 0;
      dO += (pl.eo[j] + pl.ao[j] + pl.do[j] * m) * g - pl.to[j] * h; dC += (pl.ec[j] + pl.ac[j] + pl.dc[j] * m) * g - pl.tc[j] * h; dV += (pl.ev[j] + pl.av[j] + pl.dv[j] * m) * g - pl.tv[j] * h;
    }
    out.o = dO; out.c = dC; out.v = dV;
    return out;
  }
  // col: 0 sent, 1 delivered, 2 open, 3 click, 4 convert, 5 revenue (ledger rows per block, day and channel; fat rows by exposure index)
  function planLog(pl, col, amt) {
    for (var j = 0; j < pl.n; j++) {
      pl.perf[j][col] += amt;
      if (col >= 1 && col <= 4) pl.fat[j][pl.ki[j]][col - 1] += amt;
    }
  }
  function planExposed(pl, i) { for (var j = 0; j < pl.n; j++) { var a = pl.exp[j]; if (a[i] < 255) a[i]++; } }
  // Response ledger (read by MC.affinity, never by the sim). world.content.led = {exp, opn, clk, ord}: Uint8Array(n * 5), per person and
  // content angle (the headline's angle; the body's when the headline has none). world.content.vled[variantId] = {angle, ch, blocks,
  // exp, opn, clk, ord (Uint8Array n), last (Int16Array n, sim day of the last delivery)}: the same per person and variant, so the
  // reader can compare each person with how everyone responded to that same variant (world.content.vrate[variantId] = [deliveries,
  // clicks, opens]). Opens are not recorded on SMS (the sim fixes them).
  function ledOf(world) {
    var C = world.content, n = world.profiles.n, L = C.led;
    if (!L || L.exp.length !== n * 5) L = C.led = { exp: new Uint8Array(n * 5), opn: new Uint8Array(n * 5), clk: new Uint8Array(n * 5), ord: new Uint8Array(n * 5) };
    return L;
  }
  function vledOf(world, pl) {
    var C = world.content, n = world.profiles.n, M = C.vled || (C.vled = {}), v = M[pl.v.id];
    if (!v || v.exp.length !== n) {
      v = M[pl.v.id] = { angle: pl.pa, ch: pl.ch, blocks: pl.ids.slice(), exp: new Uint8Array(n), opn: new Uint8Array(n), clk: new Uint8Array(n), ord: new Uint8Array(n), last: new Int16Array(n) };
      v.last.fill(NEVER());
    }
    return v;
  }
  function bump8(a, i) { if (a[i] < 255) a[i]++; }
  // kind: 0 delivered (exposure), 1 click, 2 order, 3 open.
  function planLedger(world, pl, i, kind, d) {
    var C = world.content, VR = C.vrate || (C.vrate = {}), vr = VR[pl.v.id] || (VR[pl.v.id] = [0, 0, 0]), vl = vledOf(world, pl), led = pl.pa >= 0 ? ledOf(world) : null, j = i * 5 + pl.pa;
    if (kind === 0) { bump8(vl.exp, i); vl.last[i] = d; vr[0]++; if (led) bump8(led.exp, j); }
    else if (kind === 1) { bump8(vl.clk, i); vr[1]++; if (led) bump8(led.clk, j); }
    else if (kind === 2) { bump8(vl.ord, i); if (led) bump8(led.ord, j); }
    else if (pl.ch !== 'sms') { bump8(vl.opn, i); vr[2]++; if (led) bump8(led.opn, j); }
  }
  SIM._contentPlan = contentPlan;
  SIM.HALF_LIFE = HALF_LIFE;

  function daysTotal(c) { return Math.max(1, (c.endTick - c.startTick) / 24); }

  // Latent paid response curves R(S) = A·(1 − e^{−S/B}) per paid channel. Writes and returns the map.
  SIM.curvesFor = function (world, c) {
    var out = {};
    if (!c || !Array.isArray(c.channels)) return out;
    CH().PAID.forEach(function (ch) {
      if (c.channels.indexOf(ch) < 0) return;
      var rng = MC.rng.fork(seedOf(world), 'curve', c.id, ch);
      var rr = CONST.roas[ch];
      var roas = rng.range(rr[0], rr[1]);
      var bf = rng.range(CONST.curveB[0], CONST.curveB[1]);
      var by = (c.budget && c.budget.byChannel && c.budget.byChannel[ch]) || 0;
      var planned = by / daysTotal(c);
      var B = planned > 0 ? bf * planned : 100;
      var A = planned > 0 ? roas * planned / (1 - Math.exp(-planned / B)) : 0;
      out[c.id + '|' + ch] = { A: A, B: B };
    });
    if (world.latent) {
      if (!world.latent.curves) world.latent.curves = {};
      sortedKeys(out).forEach(function (k) { world.latent.curves[k] = out[k]; });
    }
    return out;
  };

  /* ======================= metrics helpers ======================= */
  function dayEntry(world, d) {
    var days = world.metrics.days, idx = T().dayIndex(d);
    if (idx < 0) return null;
    while (days.length <= idx) {
      var dd = T().DAY0 + days.length;
      days.push({ day: dd, tot: newFact(), org: newFact(), c: {} });
    }
    return days[idx];
  }
  SIM._dayEntry = dayEntry;
  // Used by js/core/real.js to book real orders and attribute them (same code as the simulator, real inputs).
  SIM.realBook = function (world, i, rev, t) {
    var d = T().dayOf(t), e = dayEntry(world, d), f = F(), react = bookOrder(world, i, rev, d), facts = [e.org, e.tot];
    add(facts, f.CONV, 1); add(facts, f.REV, rev); add(facts, f.REACT, react);
    attribute(world, i, rev, t, e);
    return e;
  };
  SIM.realTouch = function (world, i, cid, ci, t) { pushTouch(world, i, allIndex(world, cid), ci, t); };

  function campDay(e, cid) {
    var cd = e.c[cid];
    if (!cd) {
      cd = { tot: newFact(), trt: {}, ctl: {}, ch: {}, v: {}, attrLast: {}, attrLin: {}, steps: {} };
      e.c[cid] = cd;
    }
    return cd;
  }
  function fact(o, k) { var f = o[k]; if (!f) { f = newFact(); o[k] = f; } return f; }
  function stepRow(cd, sid) { var r = cd.steps[sid]; if (!r) { r = [0, 0, 0]; cd.steps[sid] = r; } return r; }

  function hoursOf(world, cid, ch) {
    var H = world.metrics.hours || (world.metrics.hours = {});
    var hc = H[cid] || (H[cid] = {});
    return hc[ch] || (hc[ch] = new Float64Array(48));
  }

  // Cost booked on days before d for a campaign channel.
  function spentBefore(world, cid, ch, d) {
    var days = world.metrics.days, k = F().COST, s = 0;
    var end = Math.min(days.length, T().dayIndex(d));
    for (var i = 0; i < end; i++) {
      var cd = days[i].c && days[i].c[cid];
      var f = cd && cd.ch && cd.ch[ch];
      if (f) s += f[k];
    }
    return s;
  }

  // Remaining channel budget spread over the remaining days (ignores pause; used for the shared quota).
  function budgetRaw(world, c, ch, d) {
    var by = (c.budget && c.budget.byChannel && c.budget.byChannel[ch]) || 0;
    if (!(by > 0)) return 0;
    var daysLeft = T().dayOf(c.endTick - 1) - d + 1;
    return Math.max(0, by - spentBefore(world, c.id, ch, d)) / Math.max(1, daysLeft);
  }

  SIM.dailyBudget = function (world, cid, ch, d) {
    var c = camp(world, cid);
    if (!c || c.status !== 'live') return 0;
    if (c.channelPaused && c.channelPaused[ch]) return 0;
    if (d === undefined || d === null) d = T().dayOf(world.meta.tick);
    return budgetRaw(world, c, ch, d);
  };

  /* ======================= audiences & enrollment ======================= */
  function segBits(world, segId, cache) {
    if (cache && cache[segId]) return cache[segId];
    var s = world.segments && world.segments.byId[segId];
    if (!s) return null;
    var b = null;
    try {
      if (MC.segments && typeof MC.segments.evaluate === 'function') b = MC.segments.evaluate(world, s.rule).bits;
      else if (MC.segments && typeof MC.segments.members === 'function') b = MC.segments.members(world, segId);
    } catch (e) { b = null; }
    if (cache && b) cache[segId] = b;
    return b;
  }

  // segmentId ∪ include − suppress, evaluated now.
  function audienceBits(world, c, cache) {
    var n = world.profiles.n, out = new Uint8Array(n), i, k, b;
    var inc = [c.segmentId].concat(c.include || []);
    for (k = 0; k < inc.length; k++) {
      if (!inc[k]) continue;
      b = segBits(world, inc[k], cache);
      if (b) for (i = 0; i < n; i++) if (b[i]) out[i] = 1;
    }
    var sup = c.suppress || [];
    for (k = 0; k < sup.length; k++) {
      b = segBits(world, sup[k], cache);
      if (b) for (i = 0; i < n; i++) if (b[i]) out[i] = 0;
    }
    return out;
  }
  SIM.audienceBits = audienceBits;

  function ensureEnroll(world, cid) {
    if (!world.enroll) world.enroll = {};
    var E = world.enroll[cid];
    if (!E) {
      var n = world.profiles.n;
      E = { step: new Int16Array(n), due: new Int32Array(n), ctl: new Uint8Array(n), flags: new Uint8Array(n),
        rev: new Float32Array(n), all: new Float32Array(n), order: new Int32Array(0), entered: 0, exited: 0 };
      E.step.fill(-1);
      world.enroll[cid] = E;
    }
    return E;
  }

  function entryIndex(c) {
    var steps = (c.journey && c.journey.steps) || [];
    for (var k = 0; k < steps.length; k++) if (steps[k].type === 'entry') return k;
    return 0;
  }

  // Universal holdout: a fixed share of profiles (stable hash of the profile id) that no campaign messages on owned
  // channels. They still see organic and paid. The flag array is cached on the world under a "_" key (not digested).
  function universalHoldoutBits(world) {
    var P = world.profiles, n = P.n, pct = (world.meta && typeof world.meta.universalHoldoutPct === 'number') ? world.meta.universalHoldoutPct : 5;
    var u = world._uh;
    if (u && u.n === n && u.pct === pct && u.id === P.id) return u.bits;
    var bits = new Uint8Array(n), fnv = U().fnv1a;
    for (var i = 0; i < n; i++) bits[i] = (fnv(P.id[i] + '|uh') % 100) < pct ? 1 : 0;
    world._uh = { n: n, pct: pct, id: P.id, bits: bits };
    return bits;
  }
  SIM.universalHoldoutBits = universalHoldoutBits;
  SIM.inUniversalHoldout = function (world, i) { return universalHoldoutBits(world)[i] === 1; };

  function holdoutOf(world, c) {
    if (typeof c.holdoutPct === 'number') return c.holdoutPct;
    return (world.guardrails && typeof world.guardrails.holdoutPct === 'number') ? world.guardrails.holdoutPct : 10;
  }

  // Adds audience members with step === -1; returns the number enrolled.
  function enrollNew(world, c, tick, cache) {
    var P = world.profiles, n = P.n;
    var E = ensureEnroll(world, c.id);
    var bits = audienceBits(world, c, cache);
    var entry = entryIndex(c), hold = holdoutOf(world, c), fnv = U().fnv1a, count = 0, ai = LG ? LG.campIdx(world, c.id) : -1;
    for (var i = 0; i < n; i++) {
      if (!bits[i] || E.step[i] !== -1) continue;
      E.step[i] = entry; E.due[i] = tick;
      E.ctl[i] = (fnv(P.id[i] + '|' + c.id) % 100) < hold ? 1 : 0;
      if (LG) LG.enrolled(world, i, ai, tick, entry);   // Phase 6 M1
      count++;
    }
    E.entered += count;
    return count;
  }

  // Active members (step >= 0) by propensity descending, ties by index.
  function buildOrder(world, cid) {
    var E = world.enroll && world.enroll[cid];
    if (!E) return;
    var prop = world.profiles.prop, idx = [];
    for (var i = 0; i < E.step.length; i++) if (E.step[i] >= 0) idx.push(i);
    idx.sort(function (a, b) { var d = (prop ? prop[b] - prop[a] : 0); return d !== 0 ? d : a - b; });
    E.order = Int32Array.from(idx);
    E._ads = null;
  }

  SIM.enroll = function (world, cid, tick) {
    var c = camp(world, cid);
    if (!c) return 0;
    if (tick === undefined || tick === null) tick = world.meta.tick;
    var count = (MC.programs && MC.programs.isEvent(c)) ? programStart(world, c, tick) : enrollNew(world, c, tick);   // lane P
    buildOrder(world, cid);
    U().bump(world, 'enroll');
    return count;
  };

  /* ======================= sampling tables ======================= */
  // Ads table: treatment members with ads consent, weighted by propensity.
  function adsTable(world, cid) {
    var E = world.enroll && world.enroll[cid];
    if (!E) return null;
    if (E._ads) return E._ads;
    var P = world.profiles, bit = CH().BIT.social, n = E.step.length;
    var idx = [], w = [];
    for (var i = 0; i < n; i++) {
      if (E.step[i] === -1 || E.ctl[i]) continue;
      if (!(P.consent[i] & bit) || (P.unsub[i] & bit)) continue;
      idx.push(i); w.push(Math.max(1e-4, P.prop ? P.prop[i] : 0.05));
    }
    var cum = new Float64Array(idx.length), s = 0;
    for (var k = 0; k < idx.length; k++) { s += w[k]; cum[k] = s; }
    E._ads = { idx: Int32Array.from(idx), cum: cum, total: s };
    return E._ads;
  }

  function pickCum(tab, u) {
    var x = u * tab.total, lo = 0, hi = tab.cum.length - 1;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (tab.cum[mid] > x) hi = mid; else lo = mid + 1; }
    return lo;
  }

  function recencyOf(world, i, d) {
    var lo = world.profiles.lastOrder[i];
    if (lo === NEVER()) return 365;
    return Math.min(365, Math.max(0, d - lo));
  }

  // Organic daily hazard table η_i, cached per day under a "_" key (excluded from digests).
  function organicTable(world, d) {
    var o = world._organic;
    if (o && o.day === d && o.cum.length === world.profiles.n) return o;
    var P = world.profiles, L = world.latent && world.latent.profiles, n = P.n, K = CONST.organic;
    var cum = new Float64Array(n), s = 0;
    for (var i = 0; i < n; i++) {
      var maxAff = 0;
      for (var c = 0; c < 5; c++) { var a = P.aff[i * 5 + c]; if (a > maxAff) maxAff = a; }
      var p0 = L && L.p0 ? L.p0[i] : 0;
      s += sig(K.base + K.p0 * p0 + K.aff * maxAff + K.recency * recencyOf(world, i, d));
      cum[i] = s;
    }
    o = { day: d, cum: cum, total: s };
    world._organic = o;
    return o;
  }

  /* ======================= profile events ======================= */
  function allIndex(world, cid) {
    var all = world.campaigns.all || world.campaigns.order;
    return all.indexOf(cid);
  }

  function pushTouch(world, i, allIdx, ci, t) {
    var P = world.profiles, slot = P.tPtr[i] % 8, k = i * 8 + slot;
    P.touchC[k] = allIdx; P.touchCh[k] = ci; P.touchT[k] = t;
    P.tPtr[i] = (slot + 1) % 8;
  }

  // Credits revenue over the touch ring: last touch (100%) and linear (equal shares) within 168 ticks.
  function attribute(world, i, rev, t, e) {
    if (!(rev > 0)) return;
    var P = world.profiles, all = world.campaigns.all || world.campaigns.order;
    var hits = [], last = -1, lastT = -Infinity, chs = CH().ALL;
    // Walk the ring oldest -> newest so that on equal ticks the most recently written touch wins.
    var start = P.tPtr[i] % 8;
    for (var j = 0; j < 8; j++) {
      var k = i * 8 + ((start + j) % 8), c = P.touchC[k];
      if (c < 0 || c >= all.length) continue;
      var tt = P.touchT[k];
      if (t - tt > CONST.attrWindow || tt > t) continue;
      hits.push(k);
      if (tt >= lastT) { lastT = tt; last = k; }
    }
    attributeModels(world, i, rev, t, e);   // Phase 6 lane M3: the other attribution models and lookback windows (read in js/core/experiments.js)
    if (!hits.length) return;
    var cdL = campDay(e, all[P.touchC[last]]), chL = chs[P.touchCh[last]] || 'email';
    if (LG) LG.credit(world, i, P.touchC[last], P.touchCh[last], P.touchT[last], t, rev);   // Phase 6 M1: the order lands on the message that got the credit
    cdL.attrLast[chL] = (cdL.attrLast[chL] || 0) + rev;
    var share = rev / hits.length;
    for (var h = 0; h < hits.length; h++) {
      var cd = campDay(e, all[P.touchC[hits[h]]]), ch = chs[P.touchCh[hits[h]]] || 'email';
      cd.attrLin[ch] = (cd.attrLin[ch] || 0) + share;
    }
  }

  /* Phase 6 lane M3: attribution models side by side. For each lookback window (1, 3, 7, 14, 30 days) the order's revenue is shared over
     the touches inside it under five models: last, first, linear, position (40% first, 40% last, 20% between), decay (7-day half-life).
     Stored per campaign-day as cd.attrM[windowDays][model][channel] = dollars. Every model shares the same revenue, so totals never change. */
  var ATTR_WINDOWS = [24, 72, 168, 336, 720];
  function attributeModels(world, i, rev, t, e) {
    var P = world.profiles, all = world.campaigns.all || world.campaigns.order, chs = CH().ALL, tc = [];
    var start = P.tPtr[i] % 8, j, k;
    for (j = 0; j < 8; j++) {
      k = i * 8 + ((start + j) % 8);
      var c = P.touchC[k];
      if (c < 0 || c >= all.length || P.touchT[k] > t) continue;
      tc.push({ cid: all[c], ch: chs[P.touchCh[k]] || 'email', t: P.touchT[k], o: j });
    }
    if (!tc.length) return;
    tc.sort(function (a, b) { return (a.t - b.t) || (a.o - b.o); });
    for (var w = 0; w < ATTR_WINDOWS.length; w++) {
      var hs = [];
      for (j = 0; j < tc.length; j++) if (t - tc[j].t <= ATTR_WINDOWS[w]) hs.push(tc[j]);
      var n = hs.length;
      if (!n) continue;
      var wl = [], wf = [], wp = [], wd = [], sd = 0, h;
      for (h = 0; h < n; h++) {
        wl.push(h === n - 1 ? 1 : 0); wf.push(h === 0 ? 1 : 0);
        wp.push(n === 1 ? 1 : (n === 2 ? 0.5 : (h === 0 || h === n - 1 ? 0.4 : 0.2 / (n - 2))));
        var dw = Math.pow(0.5, (t - hs[h].t) / 168); wd.push(dw); sd += dw;
      }
      var wk = String(ATTR_WINDOWS[w] / 24), set = { last: wl, first: wf, position: wp };
      for (h = 0; h < n; h++) {
        var cd = campDay(e, hs[h].cid), am = cd.attrM || (cd.attrM = {}), wm = am[wk] || (am[wk] = { last: {}, first: {}, linear: {}, position: {}, decay: {} }), ch = hs[h].ch;
        if (wl[h]) wm.last[ch] = (wm.last[ch] || 0) + rev;
        if (wf[h]) wm.first[ch] = (wm.first[ch] || 0) + rev;
        wm.linear[ch] = (wm.linear[ch] || 0) + rev / n;
        wm.position[ch] = (wm.position[ch] || 0) + rev * wp[h];
        wm.decay[ch] = (wm.decay[ch] || 0) + rev * wd[h] / sd;
      }
    }
  }
  SIM.ATTR_WINDOW_DAYS = [1, 3, 7, 14, 30];

  // Books an order on the profile; returns 1 when it reactivates a lapsed customer.
  function bookOrder(world, i, rev, d) {
    var P = world.profiles, prev = P.lastOrder[i];
    var react = (prev === NEVER() || prev <= d - CONST.reactDays) ? 1 : 0;
    var prevOrders = P.orders[i], prevSpend = P.spend[i];   // lane P: always-on programs read these
    P.lastOrder[i] = d;
    if (P.orders[i] < 65535) P.orders[i] += 1;
    P.spend[i] += rev;
    P.aov[i] = P.orders[i] > 0 ? P.spend[i] / P.orders[i] : rev;
    // "Purchased" decisions in every journey the profile is in.
    var en = world.enroll || {}, ord = world.campaigns.order;
    for (var k = 0; k < ord.length; k++) {
      var E = en[ord[k]];
      if (!E || E.step[i] === -1) continue;
      E.flags[i] |= 4;
      var cc = world.campaigns.byId[ord[k]];
      journeyOrdered(world, E, cc, i);   // lane J: step stats and exit-on-order
      if (E.all && cc && (cc.status === 'live' || cc.status === 'paused')) E.all[i] += rev;   // everything this person spent while the campaign ran
    }
    if (MC.programs) MC.programs.afterOrder(world, i, prevOrders, prevSpend, world.meta.tick);   // lane P
    return react;
  }

  function add(list, k, v) { for (var j = 0; j < list.length; j++) list[j][k] += v; }

  /* ======================= always-on programs: enrolment (lane P) =======================
     A program (campaign.program) enters people when its trigger fires, not in one bulk step. Events come from the lifecycle ledger
     (js/core/programs.js); a person enters once their event is `delay` hours old and they are still eligible: in the entry audience,
     reachable on a program channel, not already in this program, past the re-entry rule, and not held by a stronger program.
     Per-program state lives on the enrolment record: pCursor (events processed up to this tick), pEnter (tick of last entry), eLog (entry
     ticks, for "per week"), pWait (people waiting for a stronger program: person, event tick, give-up tick, ...) and pStat (why people
     did not enter). */
  function progState(world, E, tick) {
    var n = world.profiles.n;
    if (!E.pEnter) { E.pEnter = new Int32Array(n); E.pEnter.fill(-1000000); E.pInit = tick; E.eLog = []; E.pWait = []; E.pStat = {}; }
    return E;
  }
  function pstat(E, k) { E.pStat[k] = (E.pStat[k] || 0) + 1; }
  // A program that just went live starts reading events from now on; nobody is enrolled in bulk.
  function programStart(world, c, tick) {
    var E = progState(world, ensureEnroll(world, c.id), tick);
    E.pCursor = tick;
    return 0;
  }
  function channelMask(c) { var m = 0, B = CH().BIT; (c.channels || []).forEach(function (ch) { if (ch === 'email' || ch === 'sms' || ch === 'push') m |= B[ch]; }); return m || 1; }
  // Other live programs this person is in right now.
  function otherPrograms(world, c, i) {
    var out = [], ord = world.campaigns.order;
    for (var k = 0; k < ord.length; k++) {
      var o = camp(world, ord[k]), Eo = world.enroll && world.enroll[ord[k]];
      if (!o || o.id === c.id || !o.program || o.status !== 'live' || !Eo || !Eo.step || Eo.step[i] < 0) continue;
      out.push({ c: o, E: Eo, p: MC.programs.norm(o.program).priority });
    }
    return out;
  }
  function reentryOk(E, pr, i, t) {
    var cur = E.step[i];
    if (cur >= 0) return false;
    if (cur === -1) return true;
    if (pr.reentry.mode === 'always') return true;
    if (pr.reentry.mode === 'never') return false;
    return t - Math.max(E.pEnter[i], E.pInit) >= pr.reentry.days * 24;
  }
  function enterProgram(world, c, E, i, t, entry, hold, fnv) {
    var P = world.profiles;
    E.step[i] = entry; E.due[i] = t; E.flags[i] = 0;
    E.ctl[i] = (fnv(P.id[i] + '|' + c.id) % 100) < hold ? 1 : 0;
    E.pEnter[i] = t; E.eLog.push(t); E.entered++;
    if (LG) LG.enrolled(world, i, LG.campIdx(world, c.id), t, entry);   // Phase 6 M1
  }
  // Event programs: take in the people whose trigger came due in (pCursor, t].
  function programEvents(world, c, t, cache) {
    var PRG = MC.programs, pr = PRG.norm(c.program), tr = pr.trigger, def = PRG.TRIGGERS[tr.type];
    var E = progState(world, ensureEnroll(world, c.id), t), P = world.profiles, never = NEVER();
    if (E.pCursor === undefined) E.pCursor = t - 1;
    if (c.status !== 'live') { E.pCursor = t; return; }   // paused or held: no backlog builds up
    var from = E.pCursor, delay = PRG.delayH(tr), cands = [], k;
    E.pCursor = t;
    PRG.scan(world, def.ev, from - delay, t - delay, function (te, i, x) {
      if (def.first && !(x & 1)) return;
      if (def.category && tr.category && Math.floor(x / 2) !== PRG.CATS.indexOf(tr.category)) return;
      if (def.form && !(MC.forms && tr.formId && MC.forms.num({ id: tr.formId }) === x)) return;   /* P8-C: a form trigger only takes in people who submitted THAT form */
      cands.push([i, te, 0]);
    });
    for (k = 0; k < E.pWait.length; k += 3) cands.push([E.pWait[k], E.pWait[k + 1], E.pWait[k + 2]]);
    E.pWait = [];
    if (!cands.length) return;
    var bits = null, bitsDone = false, entry = entryIndex(c), hold = holdoutOf(world, c), fnv = U().fnv1a, mask = channelMask(c), changed = 0;
    for (k = 0; k < cands.length; k++) {
      var i = cands[k][0], te = cands[k][1], giveUp = cands[k][2], od = T().dayOf(te), lo = P.lastOrder[i];
      if ((tr.type === 'checkout_abandoned' || tr.type === 'browse_abandoned') && lo !== never && lo >= od) { pstat(E, 'ordered'); continue; }
      if (tr.type === 'replenish' && lo !== never && lo > od) { pstat(E, 'ordered'); continue; }
      if (!bitsDone) { bitsDone = true; if (c.segmentId || (c.include || []).length) bits = audienceBits(world, c, cache); }
      if (bits && !bits[i]) { pstat(E, 'notInAudience'); continue; }
      if (!((P.consent[i] & mask) & ~P.unsub[i])) { pstat(E, 'noConsent'); continue; }
      if (!reentryOk(E, pr, i, t)) { pstat(E, E.step[i] >= 0 ? 'alreadyIn' : 'reentry'); continue; }
      var others = otherPrograms(world, c, i), blocked = false, o;
      for (o = 0; o < others.length; o++) if (others[o].p >= pr.priority) blocked = true;
      if (blocked) {   // a stronger (or equal) program has this person: wait up to 3 days for it to finish, or skip
        if (pr.onConflict === 'skip') { pstat(E, 'priority'); continue; }
        var until = giveUp || (t + 72);
        if (t >= until) { pstat(E, 'priority'); continue; }
        E.pWait.push(i, te, until);
        continue;
      }
      for (o = 0; o < others.length; o++) {   // this program is stronger: the weaker one lets go of the person
        others[o].E.step[i] = -2; others[o].E.exited = (others[o].E.exited || 0) + 1;
        if (LG && others[o].c) LG.exited(world, i, LG.campIdx(world, others[o].c.id), t, 'rule');   // Phase 6 M1
        if (others[o].E.pStat) pstat(others[o].E, 'bumped');
      }
      enterProgram(world, c, E, i, t, entry, hold, fnv);
      changed++;
    }
    if (E.eLog.length > 4000) E.eLog = E.eLog.slice(E.eLog.length - 2000);
    if (changed) buildOrder(world, c.id);
  }
  function programTick(world, t) {
    var PRG = MC.programs;
    if (!PRG || !world.campaigns) return;
    var ord = world.campaigns.order, cache = null;
    for (var k = 0; k < ord.length; k++) {
      var c = camp(world, ord[k]);
      if (!c || !c.program || (c.status !== 'live' && c.status !== 'paused') || !PRG.isEvent(c)) continue;
      if (!cache) cache = {};
      programEvents(world, c, t, cache);
    }
  }
  // Day roll: condition programs ("no order in N days") take in whoever matches their audience, and let exited people back in
  // once the re-entry window has passed. Event programs enrol hourly instead.
  // Phase 7 N5 (F13): a program set to "leave when they no longer match" lets go of people who have left its audience, once a day.
  function leaveUnmatched(world, c, t0, cache) {
    var E = world.enroll && world.enroll[c.id], steps = c.journey && c.journey.steps;
    if (!E || !E.step || !steps || !(c.segmentId || (c.include || []).length)) return;
    var bits = audienceBits(world, c, cache), n = E.step.length, left = 0;
    jx(E, t0);
    if (LG) ledgerCtx = { w: world, a: LG.campIdx(world, c.id) };
    for (var i = 0; i < n; i++) {
      if (E.step[i] < 0 || bits[i]) continue;
      jleave(E, steps, i, 'rule', t0, E.step[i]); left++;
    }
    if (left && E.pStat) pstat(E, 'unmatched');
    if (left) buildOrder(world, c.id);
  }
  function enrollDay(world, c, t0, cache) {
    var PRG = MC.programs;
    if (PRG && c.program && PRG.norm(c.program).exit.onUnmatch) leaveUnmatched(world, c, t0, cache);
    if (PRG && c.program && PRG.isEvent(c)) return;
    var fresh = enrollNew(world, c, t0, cache);
    if (!PRG || !c.program) return;
    var pr = PRG.norm(c.program), E = progState(world, ensureEnroll(world, c.id), t0), k;
    for (k = 0; k < fresh; k++) E.eLog.push(t0);
    if (pr.reentry.mode !== 'never') {
      var P = world.profiles, bits = audienceBits(world, c, cache), fnv = U().fnv1a, entry = entryIndex(c), hold = holdoutOf(world, c);
      for (var i = 0; i < P.n; i++) {
        if (!bits[i] || E.step[i] !== -2 || !reentryOk(E, pr, i, t0)) continue;
        enterProgram(world, c, E, i, t0, entry, hold, fnv);
      }
    }
    if (E.eLog.length > 4000) E.eLog = E.eLog.slice(E.eLog.length - 2000);
  }

  /* ======================= journey engine (owned channels) ======================= */
  var stepIdxCache = typeof WeakMap === 'function' ? new WeakMap() : null;
  function stepIndex(steps) {
    if (stepIdxCache && stepIdxCache.has(steps)) return stepIdxCache.get(steps);
    var m = {};
    for (var k = 0; k < steps.length; k++) m[steps[k].id] = k;
    if (stepIdxCache) stepIdxCache.set(steps, m);
    return m;
  }

  /* ---- lane J: journey step bookkeeping (per-step stats, time in step, tags, wait-until events) ----
     Lives on the campaign's enrolment record (E.since/E.ev/E.stat/E.tags), added lazily so older worlds keep working.
     Step stats are keyed by step id, so editing a journey never scrambles them. */
  var HIST_EDGES = [0, 1, 2, 4, 8, 12, 24, 48, 72, 96, 168, 336, 720];   // hours; one more bucket for "longer"
  SIM.JOURNEY_HIST = HIST_EDGES;
  var F_CONV = 8, F_DELAY = 16, F_ARMED = 64, F_STEP_CLEAR = 255 - 16 - 64;
  var EV_BIT = { open: 1, click: 2, order: 4 };
  function jx(E, tick) {
    if (!E.since) {
      var n = E.step.length;
      E.since = new Int32Array(n); E.ev = new Uint8Array(n); E.stat = {}; E.tags = {};
      for (var q = 0; q < n; q++) E.since[q] = E.step[q] >= 0 ? tick : -1;
    }
    return E;
  }
  function jstat(E, id) {
    var s = E.stat[id];
    if (!s) {
      s = E.stat[id] = { entered: 0, converted: 0, dropped: 0, hist: [], why: {}, skip: {}, delay: {}, br: {} };
      for (var b = 0; b <= HIST_EDGES.length; b++) s.hist.push(0);
    }
    return s;
  }
  function jbump(o, key) { o[key] = (o[key] || 0) + 1; }
  function jdwell(E, steps, i, t) {
    var cur = steps[E.step[i]];
    if (!cur) return;
    var dt = E.since[i] >= 0 ? Math.max(0, t - E.since[i]) : 0, b = 0;
    while (b < HIST_EDGES.length && dt > HIST_EDGES[b]) b++;
    jstat(E, cur.id).hist[b]++;
  }
  function jmove(E, steps, i, k, t) {
    jdwell(E, steps, i, t);
    E.step[i] = k; E.since[i] = t; E.ev[i] = 0; E.flags[i] &= F_STEP_CLEAR;
    jstat(E, steps[k].id).entered++;
  }
  // `at` is the index of the step this exit is credited to (usually the step they came from).
  function jleave(E, steps, i, why, t, at) {
    var credit = steps[at >= 0 && steps[at] ? at : E.step[i]];
    jdwell(E, steps, i, t);
    if (credit) { var st = jstat(E, credit.id); if (!(E.flags[i] & 4)) st.dropped++; jbump(st.why, why); }
    E.step[i] = -2; E.exited++;
    if (LG && ledgerCtx) LG.exited(ledgerCtx.w, i, ledgerCtx.a, t, why === 'goal' ? 'goal' : why === 'capped' ? 'cap' : why === 'rule' ? 'rule' : why === 'dead' ? 'dead' : why === 'finished' ? 'end' : 'other');   // Phase 6 M1
  }
  // An order by someone inside a journey: credit the step they are on; leave when the journey exits on order.
  function journeyOrdered(world, E, c, i) {
    var steps = c && c.journey && c.journey.steps, k = E.step[i];
    if (!steps || k < 0 || !steps[k]) return;
    var t = world.meta ? world.meta.tick : 0;
    jx(E, t);
    E.ev[i] |= 4;
    if (!(E.flags[i] & F_CONV)) { E.flags[i] |= F_CONV; jstat(E, steps[k].id).converted++; }
    if (c.journey.exitOnOrder && (c.status === 'live' || c.status === 'paused')) { if (LG) ledgerCtx = { w: world, a: LG.campIdx(world, c.id) }; jleave(E, steps, i, 'goal', t, k); }
  }
  // P7B-W3: a journey may also end when a person opens or clicks (journey.exitOn); order stays journey.exitOnOrder.
  function journeyEvent(world, E, c, i, ev) {
    var x = c && c.journey && c.journey.exitOn, steps = c && c.journey && c.journey.steps, k = E.step[i];
    if (!x || x.indexOf(ev) < 0 || !steps || k < 0 || !steps[k] || !(c.status === 'live' || c.status === 'paused')) return;
    if (LG) ledgerCtx = { w: world, a: LG.campIdx(world, c.id) };
    jleave(E, steps, i, 'goal', world.meta.tick, k);
  }
  SIM.journeyHistMedian = function (hist) {
    var tot = 0, b;
    for (b = 0; b < hist.length; b++) tot += hist[b];
    if (!tot) return null;
    var half = tot / 2, run = 0;
    for (b = 0; b < hist.length; b++) { run += hist[b]; if (run >= half) return b < HIST_EDGES.length ? HIST_EDGES[b] : HIST_EDGES[HIST_EDGES.length - 1] * 2; }
    return null;
  };

  var SKIP = 0, WAIT = 1, SENT = 2;
  var CPQ = { o: 0, c: 0, v: 0 };   // scratch for planFx
  var OWNED_NAMES = ['email', 'sms', 'push'];

  function ownedCampaign(world, c, t, h, d, G) {
    var E = world.enroll && world.enroll[c.id];
    var steps = c.journey && c.journey.steps;
    if (!E || !E.order.length || !steps || !steps.length) return;
    var sidx = stepIndex(steps);
    jx(E, t);
    var P = world.profiles, LP = (world.latent && world.latent.profiles) || {}, g = world.guardrails || {};
    var f = F(), chIdx = CH().IDX, BIT = CH().BIT;
    var e = dayEntry(world, d), cd = campDay(e, c.id), allIdx = allIndex(world, c.id);
    if (LG) ledgerCtx = { w: world, a: allIdx };   // Phase 6 M1: journey exits below are recorded against this campaign
    var uh = universalHoldoutBits(world);
    var quiet = g.quiet || { start: 21, end: 8, channels: ['sms', 'push'] };
    var freqCap = g.freqCap || { email: 4, sms: 2, push: 5 };
    var GR = MC.guardrails, capCtx = GR.capContext(world, c), tzOff = GR.tzOffsets(world);   // L3: daily caps + recipient-zone quiet hours
    // Phase 7 N5 (F16): people's own topic and frequency choices (MC.consent), applied at send time
    var CSm = MC.consent, prefs = CSm ? CSm.prefsMap(world) : null, cls0 = GR.messageClass(c), topic0 = CSm ? CSm.topicOf(c, cls0) : null;
    var ctlPol = c.ctl || {};
    var pol = [
      { alloc: c.alloc || {}, sendHour: c.sendHour || {}, paused: c.channelPaused || {} },
      { alloc: ctlPol.alloc || {}, sendHour: ctlPol.sendHour || {}, paused: ctlPol.channelPaused || {} }
    ];
    var elig = [{}, {}], quota = {}, rng = null, sentHere = 0, seasonD = SIM.season(d);
    var OX = MC.offers && MC.offers.sendEffect ? MC.offers.sendEffect(world, c) : null;   /* P8-F: any offer depth, with stacking rules applied */
    var slot7 = ((d % 7) + 7) % 7;
    var nextDay = T().tickOf(d + 1, 0);
    // Phase 4b (lane E): a blackout or hold in the Plan stops owned sends that day; they wait and go once it ends (MC.plan.holdsFor).
    var planHeld = !!(MC.plan && MC.plan.holdsFor && MC.plan.holdsFor(world, c, d).length);

    function eligible(k, ch) {
      if (elig[k][ch] !== undefined) return elig[k][ch];
      var a = pol[k].alloc[ch] || {}, vs = [], ws = [];
      sortedKeys(a).forEach(function (vid) {
        var v = world.variants.byId[vid];
        if (!v || v.channel !== ch || !(a[vid] > 0)) return;
        if ((k ? v.ctlStatus : v.status) !== 'live') return;
        vs.push(v); ws.push(a[vid]);
      });
      elig[k][ch] = vs.length ? { vs: vs, ws: ws } : null;
      return elig[k][ch];
    }
    function quotaLeft(ch) {
      if (quota[ch] === undefined) {
        var q = Math.floor(budgetRaw(world, c, ch, d) / CONST.unitCost[ch] + 1e-9);
        quota[ch] = q - (cd.ch[ch] ? cd.ch[ch][f.SENT] : 0);
      }
      return quota[ch];
    }
    /* P8-F: regional quiet hours (opt-in): a person in a state with a stricter rule uses the longer window; email steps after a text step may follow it */
    var RQ = MC.chx && MC.chx.regionalQuiet ? MC.chx.regionalQuiet(world) : null, qSet = MC.chx ? MC.chx.quietSettings(world) : {};
    var emailQuiet = !!qSet.emailFollowsSms && steps.some(function (x) { return x.type === 'send' && x.channel === 'sms'; });
    function quietWin(i) { return RQ && RQ.rule[i] ? RQ.windows[RQ.rule[i]] : quiet; }
    function quietFor(ch) { return (quiet.channels || []).indexOf(ch) >= 0 || (emailQuiet && ch === 'email'); }
    // The one hour a profile may receive an adaptive send (clamped out of quiet hours for sms/push).
    function adaptiveHour(i, ch) {
      var bh = P.bestHr ? P.bestHr[i] % 24 : CONST.ctlSendHour;
      if (quietFor(ch)) bh = GR.clampHour(bh, tzOff[i], quietWin(i));   // L3: quiet hours in the recipient's zone
      return bh;
    }
    function hourOk(hr, i, ch, k) {
      if (quietFor(ch) && GR.inQuietFor(hr, tzOff[i], quietWin(i))) return false;   // L3: recipient zone
      var sh = pol[k].sendHour[ch];
      if (sh === 'adaptive') return hr === adaptiveHour(i, ch);
      if (typeof sh !== 'number') sh = CONST.ctlSendHour;
      return ((hr - sh + 24) % 24) < CONST.sendWindow;
    }
    function nextOk(i, ch, k) {
      for (var j = 1; j <= 48; j++) if (hourOk((h + j) % 24, i, ch, k)) return t + j;
      return t + 24;
    }

    // Lane J: why a message was held back or skipped, counted once per person per step.
    function skipped(s, why) { jbump(jstat(E, s.id).skip, why); return SKIP; }
    function delayed(i, s, why, dueT) {
      E.due[i] = dueT;
      if (!(E.flags[i] & F_DELAY)) { E.flags[i] |= F_DELAY; jbump(jstat(E, s.id).delay, why); }
      return WAIT;
    }

    function trySend(i, s, k) {
      var ch = s.channel, ci = chIdx[ch], bit = BIT[ch];
      if (OWNED_NAMES.indexOf(ch) < 0 || c.channels.indexOf(ch) < 0 || pol[k].paused[ch]) return skipped(s, 'paused');
      if (uh[i]) return skipped(s, 'holdout');
      if (planHeld) return delayed(i, s, 'plan', nextDay);
      var el = eligible(k, ch);
      if (!el) return skipped(s, 'noContent');
      if (!(P.consent[i] & bit) || (P.unsub[i] & bit)) return skipped(s, 'consent');
      if (prefs && CSm.holds(prefs, P, i, t, ci, ch, cls0, topic0, capCtx)) return skipped(s, 'preference');
      var sup = P.supUntil[i * 3 + ci];
      if (!k && sup > t) return delayed(i, s, 'rest', sup);
      if (!hourOk(h, i, ch, k)) return delayed(i, s, 'hours', nextOk(i, ch, k));   /* P8-F: quiet hours and the send window are checked before caps (CHN-3) */
      var base7 = i * 21 + ci * 7, s7 = 0;
      for (var q = 0; q < 7; q++) s7 += P.sent7[base7 + q];
      // Caps (L3 daily cap, 7-day channel limit, Phase 7 N5 rolling-window rules). What happens next is the step's choice: wait (default), skip or drop.
      if (s7 >= (freqCap[ch] || 99) || (capCtx.limit > 0 && GR.capHit(capCtx, P, i, d)) || (capCtx.rules.length && GR.ruleHit(capCtx, capCtx.rules, P, i, t, ci))) {
        var oc = GR.onCapOf(s);
        if (oc === 'wait') return delayed(i, s, 'cap', nextDay);
        if (LG) LG.skipped(world, i, allIdx, t, 'cap');   // visible in the customer view
        jbump(jstat(E, s.id).skip, 'cap');
        if (oc === 'drop') { if (LG) ledgerCtx = { w: world, a: allIdx }; jleave(E, steps, i, 'capped', t, E.step[i]); }
        return SKIP;
      }
      if (capCtx.bypass.length && GR.ruleHit(capCtx, capCtx.bypass, P, i, t, ci)) jbump(jstat(E, s.id).delay, 'bypass');   // transactional: sent anyway, and counted
      if (quotaLeft(ch) <= 0) return delayed(i, s, 'budget', nextDay);
      if (ch === 'email' && MC.deliverability && !MC.deliverability.take(world, d)) return delayed(i, s, 'warmup', nextDay);   // Phase 7 N5: warm-up and throttle

      if (!rng) rng = MC.rng.fork(seedOf(world), 'sim', c.id, t);
      var vi = rng.weighted(el.ws), v = el.vs[vi < 0 ? 0 : vi];
      if (world.meta && world.meta.real) {   // real mode: queue the message for the outbox; nothing is simulated (js/core/real.js)
        if (MC.real && MC.real.queue) MC.real.queue(world, c, s, v, i, ch, t);
        stepRow(cd, s.id)[0]++;
        hoursOf(world, c.id, ch)[h] += 1;
        if (P.sent7[base7 + slot7] < 255) P.sent7[base7 + slot7]++;
        quota[ch]--; sentHere++; G.left--;
        return SENT;
      }
      var Lv = latentOf(world, v);
      var CPL = v.messageId ? contentPlan(world, v, d, true) : null, dq = null;
      if (CPL) { dq = planFx(world, CPL, i, CPQ); planLog(CPL, 0, 1); }
      var facts = [cd.tot, fact(cd.ch, ch), fact(k ? cd.ctl : cd.trt, ch), fact(cd.v, v.id), e.tot];
      var cost = CONST.unitCost[ch], Fi = P.fatigue[i];
      add(facts, f.SENT, 1); add(facts, f.COST, cost);
      stepRow(cd, s.id)[0]++;
      var hrs = hoursOf(world, c.id, ch);
      hrs[h] += 1;
      if (P.sent7[base7 + slot7] < 255) P.sent7[base7 + slot7]++;
      var eb = i * 9 + ci * 3;
      if (P.eng[eb] < 65535) P.eng[eb]++;
      quota[ch]--; sentHere++; G.left--;

      if (rng.float() < CONST.pd[ch]) {
        add(facts, f.DELIV, 1);
        if (CPL) { planLog(CPL, 1, 1); planLedger(world, CPL, i, 0, d); }
        pushTouch(world, i, allIdx, ci, t);
        var lk = LG ? LG.message(world, i, allIdx, ci, t, v) : -1;   // Phase 6 M1: per-person history (js/core/ledger.js), no random draws
        var ph = LP.ph ? LP.ph[i] : 12, engI = LP.eng ? LP.eng[i] : 0;
        var dc = dcirc(h, ph), hourFit = Math.exp(-(dc * dc) / 8);
        var pOpen = ch === 'sms' ? CONST.smsOpen
          : sig(CONST.a[ch] + CONST.engW * engI + Lv.qo + (dq ? dq.o : 0) + CONST.hourW * (hourFit - 0.5) - CONST.fatW * Fi);
        if (rng.float() < pOpen) {
          add(facts, f.OPEN, 1);
          if (lk >= 0) LG.mark(world, lk, 'open', t);
          if (CPL) { planLog(CPL, 2, 1); planLedger(world, CPL, i, 3, d); }
          hrs[24 + h] += 1;
          if (P.openHr[i * 24 + h] < 255) P.openHr[i * 24 + h]++;
          if (P.eng[eb + 1] < 65535) P.eng[eb + 1]++;
          E.flags[i] |= 1;
          journeyEvent(world, E, c, i, 'open');   // P7B-W3
          var prod = productFor(world, v, c, i);
          var aff = Math.max(CONST.affFloor, P.aff[i * 5 + prod.ci] || 0);
          var cf = Math.max(CONST.cfFloor, LP.cf ? LP.cf[i * 5 + ci] : 0.5);
          var pClick = sig(CONST.b[ch] + Lv.qc + (dq ? dq.c : 0) + CONST.affW * Math.log(5 * aff) + CONST.cfW * Math.log(cf));
          if (rng.float() < pClick) {
            add(facts, f.CLICK, 1);
            if (lk >= 0) LG.mark(world, lk, 'click', t);
            if (CPL) { planLog(CPL, 3, 1); planLedger(world, CPL, i, 1, d); }
            if (P.eng[eb + 2] < 65535) P.eng[eb + 2]++;
            E.flags[i] |= 2;
            journeyEvent(world, E, c, i, 'click');   // P7B-W3
            var offer = v.offer || c.offer || 'none';
            var p0 = LP.p0 ? LP.p0[i] : 0, ps = LP.priceSens ? LP.priceSens[i] : 0;
            var oLift = OX ? OX.lift : (CONST.offerLift[offer] || 0), oDisc = OX ? OX.disc : (CONST.discount[offer] || 0);
            var pConv = Math.min(CONST.convMax, sig(CONST.convBase + CONST.convP0 * p0 + Lv.qv + (dq ? dq.v : 0) + oLift -
              CONST.priceSensW * ps * (!OX && offer === 'none' ? 1 : 0)) * seasonD);
            if (rng.float() < pConv) {
              var rev = prod.price * rng.lognormal(0, CONST.revSd) * (1 - oDisc);
              var react = bookOrder(world, i, rev, d);
              add(facts, f.CONV, 1); add(facts, f.REV, rev); add(facts, f.REACT, react);
              if (CPL) { planLog(CPL, 4, 1); planLog(CPL, 5, rev); planLedger(world, CPL, i, 2, d); }
              E.rev[i] += rev;
              attribute(world, i, rev, t, e);
            }
          }
        }
        if (CPL) planExposed(CPL, i);
        if (rng.float() < CONST.unsubBase * (1 + CONST.unsubFat * Fi) * (1 + spamOf(v))) {
          P.unsub[i] |= bit;
          add(facts, f.UNSUB, 1);
        }
      }
      P.fatigue[i] = Fi + 1;
      return SENT;
    }

    // Moves profile i to the step with id `id`; a missing target exits the journey.
    function go(i, id) {
      var k = (id === undefined || id === null) ? undefined : sidx[id];
      if (k === undefined) { jleave(E, steps, i, 'dead', t, E.step[i]); return false; }
      jmove(E, steps, i, k, t);
      return true;
    }

    // One yes/no rule about profile i (decide steps and branch rules).
    function ruleYes(i, r) {
      r = r || {};
      if (r.kind === 'opened') return !!(E.flags[i] & 1);
      if (r.kind === 'clicked') return !!(E.flags[i] & 2);
      if (r.kind === 'purchased') return !!(E.flags[i] & 4);
      if (r.kind === 'did') return !!(E.flags[i] & (EV_BIT[r.event] || 0));   // lane J: did <event> since entry
      if (r.kind === 'consent') { var bt = BIT[r.value] || 0; return !!(P.consent[i] & bt) && !(P.unsub[i] & bt); }
      if (r.kind === 'propensityAbove') return (P.prop ? P.prop[i] : 0) > (+r.value || 0);
      if (r.kind === 'hasTag') { var tg = E.tags[r.tag]; return !!(tg && tg[i]); }
      if (r.kind === 'bestChannelIs') { var bc = P.bestCh ? P.bestCh[i] : 255; return OWNED_NAMES[bc] === r.value; }
      return false;
    }

    function decide(i, s) {
      var r = s.rule || {}, yes = false, target;
      if (r.kind === 'bestChannel') {
        var b = P.bestCh ? P.bestCh[i] : 255;
        var name = OWNED_NAMES[b];
        target = (name && s.branches && s.branches[name]) || null;
        yes = !!target;
        if (!target) target = s.no;
      } else {
        yes = ruleYes(i, r);
        target = yes ? s.yes : s.no;
      }
      stepRow(cd, s.id)[yes ? 1 : 2]++;
      return target;
    }

    // Random split: a stable share per person (hash of person, campaign and step), so edits never reshuffle people.
    function splitPick(i, s) {
      var x = U().fnv1a(P.id[i] + '|' + c.id + '|' + s.id) % 100, cum = 0, list = s.split || [];
      for (var q = 0; q < list.length; q++) { cum += list[q].pct; if (x < cum) return list[q]; }
      return list[list.length - 1];
    }
    function setTag(i, s) {
      var arr = E.tags[s.tag];
      if (!arr) arr = E.tags[s.tag] = new Uint8Array(E.step.length);
      arr[i] = s.op === 'untag' ? 0 : 1;
      jbump(jstat(E, s.id).br, s.op === 'untag' ? 'removed' : 'tagged');
    }
    // Wait until an event or a time of day, with a longest wait. Returns 'wait', 'happened' or 'timeout'.
    var EVF = { open: 1, click: 2, order: 4 };
    function waitUntilState(i, s) {
      var u = s.until || {}, dl = E.since[i] + Math.max(1, s.maxH | 0);
      if (u.kind === 'hour') {
        var dh = (((u.hour | 0) - h) % 24 + 24) % 24;
        if (dh === 0) return 'happened';
        if (t >= dl) return 'timeout';
        E.due[i] = Math.min(t + dh, dl);
        return 'wait';
      }
      if (E.ev[i] & (EVF[u.event] || 0)) return 'happened';
      if (t >= dl) return 'timeout';
      E.due[i] = t + 1;
      return 'wait';
    }

    var order = E.order, step = E.step, due = E.due, ctl = E.ctl, maxTr = CONST.maxTransitions;
    // Staged rollout (Phase 4, lane D): while stage one runs, or is held, only a stable share of the audience (by id hash) leaves the
    // entry step; everyone else waits there, still due, and goes the moment the rest is released. Treatment and holdout are cut alike.
    var RO = c.rollout && (c.rollout.state === 'stage' || c.rollout.state === 'held') ? c.rollout : null;
    var roEntry = RO ? entryIndex(c) : -1, roKey = RO ? '|' + c.id + '|ro' : '', roFnv = U().fnv1a;
    for (var oi = 0; oi < order.length; oi++) {
      if (sentHere >= CONST.capCampaign || G.left <= 0) break;
      var i = order[oi];
      if (step[i] < 0 || due[i] > t) continue;
      if (RO && step[i] === roEntry && (roFnv(P.id[i] + roKey) % 100) >= RO.pct) continue;
      var k = ctl[i] ? 1 : 0, tr = 0, lastK = step[i];   // lastK: the last step where time passes (wait or send); exits are credited to it
      for (;;) {
        if (tr >= maxTr) { due[i] = t + 1; break; }
        tr++;
        var s = steps[step[i]], curK = step[i];
        if (!s) { jleave(E, steps, i, 'removed', t, -1); break; }
        if (s.type === 'entry') {
          E.since[i] = t; E.ev[i] = 0; E.flags[i] &= 7; jstat(E, s.id).entered++;   // a fresh start (also on re-entry)
          if (!go(i, s.next)) break;
        }
        else if (s.type === 'wait') {
          if (E.flags[i] & F_ARMED) { E.flags[i] &= 255 - F_ARMED; if (!go(i, s.next)) break; }   // waited: move on
          else { E.flags[i] |= F_ARMED; due[i] = t + Math.max(1, s.waitH | 0); break; }
        }
        else if (s.type === 'waitUntil') {
          var wu = waitUntilState(i, s);
          if (wu === 'wait') break;
          jbump(jstat(E, s.id).br, wu);
          if (!go(i, wu === 'timeout' && s.timeout !== undefined ? s.timeout : s.next)) break;
        }
        else if (s.type === 'exit') { jleave(E, steps, i, 'finished', t, lastK); break; }
        else if (s.type === 'decide') { if (!go(i, decide(i, s))) break; }
        else if (s.type === 'split') { var sp = splitPick(i, s); jbump(jstat(E, s.id).br, sp.id); if (!go(i, sp.next)) break; }
        else if (s.type === 'branch') {
          var cs = s.cases || [], hit = null;
          for (var ci2 = 0; ci2 < cs.length && !hit; ci2++) if (ruleYes(i, cs[ci2].rule)) hit = cs[ci2];
          jbump(jstat(E, s.id).br, hit ? hit.id : 'else');
          if (!go(i, hit ? hit.next : s.else)) break;
        }
        else if (s.type === 'update') { setTag(i, s); if (!go(i, s.next)) break; }
        /* P8-F: goal, engagement split, ad audience, webhook, best channel */
        else if (s.type === 'goal') {
          var gbit = { order: 4, click: 2, open: 1 }[s.event] || 4;
          if (E.flags[i] & gbit) { jbump(jstat(E, s.id).br, 'reached'); jleave(E, steps, i, 'goal', t, lastK); break; }
          jbump(jstat(E, s.id).br, 'notYet');
          if (!go(i, s.next)) break;
        }
        else if (s.type === 'engage') { var egl = MC.chx.engagement(P, i).label; jbump(jstat(E, s.id).br, egl); if (!go(i, s.paths && s.paths[egl])) break; }
        else if (s.type === 'sync' || s.type === 'webhook') {
          var hb = jstat(E, s.id).br;
          if (world.meta && world.meta.real) jbump(hb, 'notSent');
          else if (s.type === 'sync' ? !s.audienceId : !MC.chx.hookOk(s.url, P.id[i])) jbump(hb, 'failed');
          else jbump(hb, s.type === 'sync' ? (s.op === 'remove' ? 'removed' : 'added') : 'sent');
          if (!go(i, s.next)) break;
        }
        else if (s.type === 'best') {
          if (sentHere >= CONST.capCampaign || G.left <= 0) break;
          var bc = MC.chx.bestChannel(world, i, s, c), bst = jstat(E, s.id);
          if (!bc.channel) { jbump(bst.skip, 'consent'); if (!go(i, s.next)) break; continue; }
          jbump(bst.br, bc.channel); if (bc.moved) jbump(bst.br, 'moved');
          var bres = trySend(i, { id: s.id, type: 'send', channel: bc.channel === 'inapp' ? 'push' : bc.channel, onCap: s.onCap }, k);
          if (bres === WAIT) break;
          if (step[i] < 0) break;
          if (!go(i, s.next)) break;
        }
        else if (s.type === 'send') {
          if (sentHere >= CONST.capCampaign || G.left <= 0) break;   // cap: stays due, retried next tick
          var res = trySend(i, s, k);
          if (res === WAIT) break;
          if (step[i] < 0) break;   // left the journey during the send (exit on order)
          if (!go(i, s.next)) break;
        } else { jleave(E, steps, i, 'dead', t, step[i]); break; }
        if (s.type === 'send' || s.type === 'best' || s.type === 'wait' || s.type === 'waitUntil') lastK = curK;
      }
    }
  }

  /* ======================= paid channels ======================= */
  function campaignAov(world, c) {
    var pi = prodInfo(world);
    if (c.productFocus && pi.byId[c.productFocus]) return pi.byId[c.productFocus].price || pi.mean;
    return pi.mean || 100;
  }

  // Day-to-day spend variation on paid channels: a weekday effect (index 0 is Sunday), a slow channel drift and auction noise,
  // all deterministic per campaign, channel and day, so spend differs from the even plan and marginal
  // returns can be compared. The remaining budget is re-spread each day, so totals still land on plan.
  var PAID_DOW = { social: [1.10, 0.92, 0.95, 1.00, 1.00, 1.08, 1.18], web: [0.88, 1.12, 1.08, 1.04, 1.00, 0.96, 0.84] };
  function paidDayFactor(world, c, ch, d) {
    var dow = T().dowOfDay(d);
    var wk = (PAID_DOW[ch] || PAID_DOW.social)[dow];
    var rng = MC.rng.fork(seedOf(world), 'paidDay', c.id, ch, d);
    var noise = 0.6 + 0.8 * rng.float();
    var drift = 1 + 0.15 * Math.sin((d + (ch === 'web' ? 2 : 0)) * 0.9 + (c.id.length + ch.length));
    // Auction spend also follows seasonal demand, which keeps spend and revenue moving together.
    return Math.max(0.4, Math.min(1.9, wk * noise * drift * Math.pow(SIM.season(d) / 1.1, 0.8)));
  }

  function paidCampaign(world, c, t, h, d) {
    var f = F(), e = dayEntry(world, d), cd = campDay(e, c.id), allIdx = allIndex(world, c.id);
    CH().PAID.forEach(function (ch) {
      if (c.channels.indexOf(ch) < 0 || (c.channelPaused && c.channelPaused[ch])) return;
      var S = SIM.dailyBudget(world, c.id, ch, d);
      if (!(S > 0)) return;
      S = Math.min(S * paidDayFactor(world, c, ch, d), S * Math.max(1, T().dayOf(c.endTick - 1) - d + 1));
      var key = c.id + '|' + ch;
      var curve = (world.latent && world.latent.curves && world.latent.curves[key]) || SIM.curvesFor(world, c)[key];
      if (!curve) return;
      var spend = S * HOUR_SHAPE[h];
      var rng = MC.rng.fork(seedOf(world), 'paid', c.id, ch, t);

      var a = (c.alloc && c.alloc[ch]) || {}, vs = [], ws = [], qsum = 0, liveN = 0;
      MC.catalog.variantsOf(world, c.id, ch).forEach(function (v) {
        if (v.status !== 'live') return;
        var pplan = v.messageId ? contentPlan(world, v, d, false) : null;
        qsum += latentOf(world, v).qc + (pplan ? pplan.sumC : 0); liveN++;
        if (a[v.id] > 0) { vs.push(v); ws.push(a[v.id]); }
      });
      var creativeQ = liveN ? Math.exp(qsum / liveN) : 1;
      var aov = campaignAov(world, c);
      var R = curve.B > 0 ? curve.A * (1 - Math.exp(-S / curve.B)) : 0;
      var lam = R * creativeQ * SIM.season(d) * HOUR_SHAPE[h] / Math.max(1, aov);
      var impr = spend / CONST.cpm[ch] * 1000;
      var clicks = rng.binomial(Math.round(impr), CONST.ctrPaid[ch]);
      // Auction demand is steadier than a pure Poisson count: orders are spread through the day by systematic
      // sampling from a per-day offset, so the daily total tracks spend (within one order) rather than jittering.
      var lamDay = lam / HOUR_SHAPE[h], u0 = MC.rng.fork(seedOf(world), 'paidOrd', c.id, ch, d).float();
      var conv = Math.floor(u0 + lamDay * HOUR_CUM[h + 1]) - Math.floor(u0 + lamDay * HOUR_CUM[h]);
      var chF = fact(cd.ch, ch), facts = [cd.tot, chF, e.tot];
      add(facts, f.COST, spend); add(facts, f.IMPR, impr); add(facts, f.CLICK, clicks);
      var wsum = 0, j;
      for (j = 0; j < ws.length; j++) wsum += ws[j];
      for (j = 0; j < vs.length; j++) {
        var vf = fact(cd.v, vs[j].id), sh = ws[j] / wsum;
        vf[f.COST] += spend * sh; vf[f.IMPR] += impr * sh; vf[f.CLICK] += clicks * sh;
      }
      if (!conv) return;
      var tab = adsTable(world, c.id), E = world.enroll && world.enroll[c.id];
      for (var n = 0; n < conv; n++) {
        var vi = vs.length ? rng.weighted(ws) : -1, v = vi >= 0 ? vs[vi] : null;
        var offer = (v && v.offer) || c.offer || 'none', disc = 1 - (CONST.discount[offer] || 0);
        var rev, react = 0;
        if (tab && tab.total > 0) {
          var i = tab.idx[pickCum(tab, rng.float())];
          var prod = productFor(world, v, c, i);
          rev = prod.price * rng.lognormal(0, CONST.revSd * 0.5) * disc;
          pushTouch(world, i, allIdx, CH().IDX[ch], t);
          react = bookOrder(world, i, rev, d);
          if (E) E.rev[i] += rev;
          attribute(world, i, rev, t, e);
        } else {
          rev = aov * rng.lognormal(0, CONST.revSd * 0.5) * disc;
        }
        var cf = v ? [cd.tot, chF, e.tot, fact(cd.v, v.id)] : facts;
        add(cf, f.CONV, 1); add(cf, f.REV, rev); add(cf, f.REACT, react);
      }
    });
  }

  /* ======================= organic orders ======================= */
  function organic(world, t, h, d) {
    var tab = organicTable(world, d);
    if (!(tab.total > 0)) return 0;
    var rng = MC.rng.fork(seedOf(world), 'organic', t);
    var nOrd = rng.poisson(tab.total * SIM.season(d) * HOUR_SHAPE[h]);
    if (!nOrd) return 0;
    var f = F(), e = dayEntry(world, d), pi = prodInfo(world);
    for (var k = 0; k < nOrd; k++) {
      var i = pickCum(tab, rng.float());
      var prod = topProductOf(world, i);
      var rev = (prod ? prod.price : pi.mean) * rng.lognormal(0, CONST.revSd);
      var react = bookOrder(world, i, rev, d);
      var facts = [e.org, e.tot];
      add(facts, f.CONV, 1); add(facts, f.REV, rev); add(facts, f.REACT, react);
      attribute(world, i, rev, t, e);
    }
    return nOrd;
  }

  /* ======================= status transitions ======================= */
  var GOAL_IDX = { revenue: 'REV', conversions: 'CONV', reactivation: 'REACT', engagement: 'CLICK', launch: 'CONV' };
  function goalValue(world, c) {
    var k = F()[GOAL_IDX[c.goal && c.goal.type] || 'REV'], days = world.metrics.days, s = 0;
    for (var i = 0; i < days.length; i++) { var cd = days[i].c && days[i].c[c.id]; if (cd) s += cd.tot[k]; }
    return s;
  }
  SIM.goalValue = goalValue;

  function campaignOfProposal(world, p) {
    var tg = p.target || {};
    if (tg.kind === 'campaign') return tg.id;
    if (tg.kind === 'variant') { var v = world.variants.byId[tg.id]; return v ? v.campaignId : null; }
    var acts = p.actions || [];
    for (var j = 0; j < acts.length; j++) {
      var pl = acts[j].payload || {};
      if (pl.variant && pl.variant.campaignId) return pl.variant.campaignId;
      if (typeof pl.campaignId === 'string') return pl.campaignId;
      if (typeof pl.id === 'string' && /^c-/.test(pl.id) && acts[j].type.indexOf('campaign/') === 0) return pl.id;
    }
    return null;
  }
  SIM.campaignOfProposal = campaignOfProposal;

  function statusStep(world, t, d) {
    var order = world.campaigns.order.slice(), feed = MC.catalog.addFeed;
    order.forEach(function (cid) {
      var c = camp(world, cid);
      if (!c) return;
      if (c.status === 'scheduled' && c.startTick <= t) {
        var r = MC.catalog.apply(world, { type: 'campaign/setStatus', payload: { id: cid, status: 'live' } }, { origin: 'sim', tick: t });
        if (r.ok) {
          var E = world.enroll && world.enroll[cid];
          feed(world, { tick: t, kind: 'campaign', entity: { kind: 'campaign', id: cid }, tone: 'good',
            text: c.name + ' went live with ' + MC.fmt.num(E ? E.entered : 0) + ' people in its journey' });
        }
      } else if (c.status === 'live' && c.rollout && c.rollout.state === 'stage' && MC.launch && MC.launch.rolloutVerdict) {
        // Staged rollout (lane D): when stage one is over, release the rest if it held up to the forecast, otherwise hold and ask.
        var rv = MC.launch.rolloutVerdict(world, c, t);
        if (rv) MC.catalog.apply(world, { type: 'campaign/setRollout', payload: { id: cid, state: rv.state, result: rv.result } }, { origin: 'sim', tick: t });   /* P8-F: state may be 'advance' (next ramp stage) */
      }
      if ((c.status === 'live' || c.status === 'paused') && c.endTick <= t) {
        var r2 = MC.catalog.apply(world, { type: 'campaign/setStatus', payload: { id: cid, status: 'completed' } }, { origin: 'sim', tick: t });
        if (r2.ok) {
          var tgt = c.goal && c.goal.target > 0 ? c.goal.target : 0;
          var pct = tgt ? goalValue(world, c) / tgt : 0;
          feed(world, { tick: t, kind: 'campaign', entity: { kind: 'campaign', id: cid }, tone: pct >= 1 ? 'good' : (pct >= 0.85 ? 'neutral' : 'warn'),
            text: c.name + ' completed at ' + MC.fmt.pct(pct, 0) + ' of goal' });
        }
      }
    });
    // Pending proposals whose campaign is now completed or removed expire.
    var open = (world.proposals && world.proposals.open) || [];
    open.slice().forEach(function (pid) {
      var p = world.proposals.byId[pid];
      if (!p || p.status !== 'pending') return;
      var cid = campaignOfProposal(world, p);
      if (!cid) return;
      var c = camp(world, cid);
      if (c && c.status !== 'completed') return;
      var reason = c ? 'Expired: the campaign has ended.' : 'Expired: the campaign was deleted.';
      if (MC.runtime && typeof MC.runtime.expire === 'function') MC.runtime.expire(world, pid, reason, t);
      else MC.catalog.closeProposal(world, p, { status: 'expired', reason: reason, decidedTick: t });
    });
  }

  /* ======================= day roll (§10.6 step 2) ======================= */
  SIM.dayRoll = function (world, d) {
    var P = world.profiles, n = P.n, i, k;
    // 1. metrics entry for the new day (+ entries for running campaigns)
    var e = dayEntry(world, d);
    world.campaigns.order.forEach(function (cid) {
      var c = camp(world, cid);
      if (c && (c.status === 'live' || c.status === 'paused')) campDay(e, cid);
    });
    // 2. fatigue decay
    for (i = 0; i < n; i++) P.fatigue[i] *= CONST.fatigueDecay;
    // 3. clear today's 7-day send slot
    var slot = ((d % 7) + 7) % 7;
    for (i = 0; i < n; i++) { var b = i * 21 + slot; P.sent7[b] = 0; P.sent7[b + 7] = 0; P.sent7[b + 14] = 0; }
    // 4. hour histograms decay
    var H = world.metrics.hours || {};
    sortedKeys(H).forEach(function (cid) {
      sortedKeys(H[cid]).forEach(function (ch) { var a = H[cid][ch]; for (var j = 0; j < a.length; j++) a[j] *= CONST.hoursDecay; });
    });
    // 5. visits30 (a real workspace has no synthetic visits: they come from the backend)
    var real = !!(world.meta && world.meta.real);
    if (!real) {
      var rng = MC.rng.fork(seedOf(world), 'day', d), LP = (world.latent && world.latent.profiles) || {};
      for (i = 0; i < n; i++) {
        var lam = CONST.visits.base + CONST.visits.eng * sig(LP.eng ? LP.eng[i] : 0);
        P.visits30[i] = Math.min(255, Math.round(P.visits30[i] * 29 / 30 + rng.poisson(lam)));
      }
    }
    // 6. rescoring (weekly warm refit on Mondays)
    var M = MC.models || {};
    try {
      if (T().dowOfDay(d) === 1 && typeof M.fitPropensity === 'function') {
        var ms = world.modelState || {};
        var coef = M.fitPropensity(world, ms.coef);
        if (coef && coef.length && ms.coef && coef !== ms.coef) for (k = 0; k < ms.coef.length && k < coef.length; k++) ms.coef[k] = coef[k];
      }
      if (typeof M.scoreProfiles === 'function') M.scoreProfiles(world);
    } catch (err) { if (window.console) console.error(err); }
    // 7. segment recounts (no ver change: counts are not authored fields)
    var cache = {};
    if (world.segments && world.segments.order.length && MC.segments && typeof MC.segments.evaluate === 'function') {
      var ss = world.segments, byId = assign({}, ss.byId);
      ss.order.forEach(function (id) {
        var s = byId[id];
        if (!s) return;
        var r;
        try { r = MC.segments.evaluate(world, s.rule); } catch (err) { r = null; }
        if (!r) return;
        cache[id] = r.bits;
        var hist = (s.countHist || []).concat([r.count]);
        if (hist.length > 8) hist = hist.slice(hist.length - 8);
        byId[id] = assign({}, s, { count: r.count, countDay: d, countHist: hist });
      });
      world.segments = assign({}, ss, { byId: byId });
      U().bump(world, 'segCounts');
    }
    if (MC.programs) MC.programs.dayRoll(world, d);   // lane P: today's lifecycle events (signup, checkout, browse, birthday)
    // 8–9. dynamic entry and daily re-ordering
    var t0 = T().tickOf(d, 0);

    world.campaigns.order.forEach(function (cid) {
      var c = camp(world, cid);
      if (!c) return;
      if (c.status === 'live') enrollDay(world, c, t0, cache);   // lane P: programs re-enter people here, event programs enrol hourly
      if (c.status === 'live' || c.status === 'paused') buildOrder(world, cid);
    });
    // 10. organic hazard table (ads tables were reset by buildOrder and rebuild lazily); a real workspace has no synthetic orders
    world._organic = null;
    if (!real) organicTable(world, d);
    U().bump(world, 'metrics', 'profiles', 'enroll');
    if (MC.chx && MC.chx.onDay) MC.chx.onDay(world, d, t0);   /* P8-F: in-app, web push, MMS, organic posts and paid structures advance one day (a logged sim action) */
  };

  /* ======================= hourly step (§10.6 steps 3–7) ======================= */
  SIM.step = function (world, t) {
    if (t === undefined || t === null) t = world.meta.tick;
    var h = T().hourOf(t), d = T().dayOf(t);
    var e = dayEntry(world, d);
    statusStep(world, t, d);
    var live = [];
    world.campaigns.order.forEach(function (cid) {
      var c = camp(world, cid);
      if (!c) return;
      if (c.status === 'live' || c.status === 'paused') campDay(e, cid);
      if (c.status === 'live') live.push(c);
    });
    var G = { left: CONST.capGlobal };
    var conv0 = e.tot[F().CONV];
    // Stop everything: no message goes out and no ad money is spent this hour (organic traffic still happens).
    var stopped = MC.guardrails && MC.guardrails.frozen && MC.guardrails.frozen(world);
    if (!stopped) programTick(world, t);   // lane P: people whose trigger fired enter their program before it sends
    for (var k = 0; !stopped && k < live.length; k++) ownedCampaign(world, live[k], t, h, d, G);
    if (!(world.meta && world.meta.real)) {   // a real workspace: no synthetic ad spend or organic orders (real messages go to the outbox)
      for (k = 0; !stopped && k < live.length; k++) paidCampaign(world, live[k], t, h, d);
      organic(world, t, h, d);
    }
    U().bump(world, 'metrics', 'profiles', 'enroll');
    return { sends: CONST.capGlobal - G.left, events: e.tot[F().CONV] - conv0 };
  };
})();
