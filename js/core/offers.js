/* Marketing Cloud - MC.offers: offers and codes (Phase 4, lane B).
   An offer is a world object (world.offers = { byId, order, settings, declined }) changed only by logged catalog actions (offer/*,
   campaign/setOffer in js/core/catalog.js, block "offers"). Campaigns reference one by id (campaign.offerId); the old five-value
   `campaign.offer` enum stays and still drives the simulator and the message copy, so old campaigns read exactly as before.
   What messages and the sample simulator can express today is 15% off, 25% off, free shipping and a free gift (MC.offers.enumFor);
   any other depth works as a library offer and for codes, and the Offers tab says so before it is attached to a campaign.
   Codes: one shared code, or unique per person. In the sample they are derived from the offer id and a counter (deterministic, nothing
   stored per code); in a real workspace the backend makes them (POST /api/offers/:id/codes, a Shopify price rule when connected).
   Numbers: redemptions, margin given away and incrementality come from MC.metrics (campaign totals and the holdout), never invented.
   Forecasts: the sample uses the simulator's response to offers; a real workspace uses only its own past campaigns and says "not
   enough history" when there is none. Pure reads over the world; no clock, no randomness. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var O = MC.offers = MC.offers || {};
  var assign = Object.assign;

  function U() { return MC.util; }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function sortedKeys(o) { return Object.keys(o || {}).sort(); }
  function money(x, o) { return MC.fmt.money(x, o); }
  function num(x) { return MC.fmt.num(Math.round(x)); }
  function isReal(world) { return !!(world && world.meta && world.meta.real); }

  /* ======================= the model ======================= */
  O.TYPES = ['percent', 'amount', 'freeship', 'gift'];
  O.TYPE_LABEL = { percent: 'Percent off', amount: 'Amount off', freeship: 'Free shipping', gift: 'Free gift' };
  O.STATUSES = ['draft', 'active', 'archived'];
  // The offers messages and the sample simulator know today (campaign.offer enum) and the offer each one stands for.
  O.TIERS = {
    freeship: { type: 'freeship', value: 0, label: 'Free shipping' },
    pct15: { type: 'percent', value: 15, label: '15% off' },
    pct25: { type: 'percent', value: 25, label: '25% off' },
    gift: { type: 'gift', value: 0, label: 'Free gift' }
  };
  O.TIER_ORDER = ['none', 'freeship', 'pct15', 'pct25', 'gift'];
  var DEFAULT_SETTINGS = { marginFloorPct: 30, typicalMarginPct: null, shippingCost: 8, giftCost: 12 };

  O.enumFor = function (offer) {
    if (!offer) return 'none';
    if (offer.type === 'freeship') return 'freeship';
    if (offer.type === 'gift') return 'gift';
    if (offer.type === 'percent') return offer.value === 15 ? 'pct15' : (offer.value === 25 ? 'pct25' : null);
    return null;
  };
  O.sendable = function (offer) { return O.enumFor(offer) !== null; };
  O.TIER_NOTE = 'Messages can say 15% off, 25% off, free shipping or a free gift today. Other offers work for codes; pick one of those to put it on a campaign.';

  O.settings = function (world) { return assign({}, DEFAULT_SETTINGS, (world && world.offers && world.offers.settings) || {}); };
  O.get = function (world, id) { return (world && world.offers && world.offers.byId && world.offers.byId[id]) || null; };
  O.list = function (world) {
    var S = world && world.offers;
    return S && S.order ? S.order.map(function (id) { return S.byId[id]; }).filter(Boolean) : [];
  };

  // norm(spec) -> a complete offer body (no id or bookkeeping).
  O.norm = function (s) {
    s = isObj(s) ? s : {};
    var type = O.TYPES.indexOf(s.type) >= 0 ? s.type : 'percent';
    var codes = isObj(s.codes) ? s.codes : {};
    var mode = ['none', 'shared', 'unique'].indexOf(codes.mode) >= 0 ? codes.mode : 'none';
    var caps = isObj(s.caps) ? s.caps : {};
    return {
      name: typeof s.name === 'string' ? s.name.trim() : '',
      type: type, value: type === 'freeship' || type === 'gift' ? 0 : (isNum(s.value) ? s.value : 0),
      minSpend: isNum(s.minSpend) ? s.minSpend : 0,
      segmentId: typeof s.segmentId === 'string' && s.segmentId ? s.segmentId : null,
      startTick: isNum(s.startTick) ? s.startTick : null, endTick: isNum(s.endTick) ? s.endTick : null,
      caps: { perPerson: isNum(caps.perPerson) ? caps.perPerson : 1, total: isNum(caps.total) ? caps.total : null },
      stock: typeof s.stock === 'string' ? s.stock.trim().slice(0, 140) : '',
      status: O.STATUSES.indexOf(s.status) >= 0 ? s.status : 'draft',
      /* P7B-W2: where it may be used, how much discount it may give away, who wins when two apply */
      channels: Array.isArray(s.channels) && s.channels.length ? s.channels.filter(function (c) { return MC.CH && MC.CH.ALL.indexOf(c) >= 0; }).sort() : null,
      budgetCap: isNum(s.budgetCap) && s.budgetCap > 0 ? s.budgetCap : null, priority: isNum(s.priority) && s.priority >= 1 && s.priority <= 9 ? Math.round(s.priority) : 5,
      stackable: s.stackable === true, exclusive: s.exclusive === true,
      codes: { mode: mode, shared: typeof codes.shared === 'string' ? codes.shared : null, prefix: typeof codes.prefix === 'string' ? codes.prefix : null,
        count: isNum(codes.count) ? codes.count : null, where: codes.where === 'shopify' || codes.where === 'server' ? codes.where : 'sample', tick: isNum(codes.tick) ? codes.tick : null,
        note: typeof codes.note === 'string' ? codes.note.slice(0, 200) : '' }
    };
  };

  // Plain-words label: "15% off", "$10 off", "Free shipping", "Free gift".
  O.label = function (o) {
    if (!o) return 'No offer';
    if (o.type === 'percent') return o.value + '% off';
    if (o.type === 'amount') return '$' + o.value + ' off';
    return o.type === 'freeship' ? 'Free shipping' : 'Free gift';
  };
  O.describe = function (o) {
    var bits = [O.label(o)];
    if (o.minSpend > 0) bits.push('over ' + money(o.minSpend));
    return bits.join(' ');
  };

  // The label a campaign shows: its offer object when it has one, else the old enum.
  O.labelOfCampaign = function (world, c) {
    var o = c && c.offerId ? O.get(world, c.offerId) : null;
    if (o) return o.name || O.label(o);
    var t = c && O.TIERS[c.offer];
    return t ? t.label : 'No offer';
  };

  O.specErr = function (world, s, ctx) {
    if (!isObj(s)) return 'Describe the offer.';
    var n = O.norm(s);
    if (!n.name) return 'Give the offer a name.';
    if (n.name.length > 60) return 'Names are limited to 60 characters.';
    if (O.TYPES.indexOf(s.type) < 0) return 'Pick an offer type.';
    if (n.type === 'percent' && !(n.value >= 1 && n.value <= 70 && Math.floor(n.value) === n.value)) return 'A percent offer is a whole number from 1 to 70.';
    if (n.type === 'amount' && !(n.value > 0 && n.value <= 1000)) return 'An amount offer is above $0 and up to $1,000.';
    if (!(n.minSpend >= 0 && n.minSpend <= 10000)) return 'Minimum spend is $0 to $10,000.';
    if (n.segmentId && !(world.segments && world.segments.byId[n.segmentId])) return 'Pick an audience that exists.';
    if (n.startTick !== null && n.endTick !== null && n.endTick <= n.startTick) return 'The end must come after the start.';
    if (!(n.caps.perPerson >= 1 && n.caps.perPerson <= 20 && Math.floor(n.caps.perPerson) === n.caps.perPerson)) return 'Per-person use is 1 to 20.';
    if (n.caps.total !== null && !(n.caps.total >= 1 && Math.floor(n.caps.total) === n.caps.total)) return 'The total cap is a whole number of 1 or more.';
    if (n.channels && (!Array.isArray(s.channels) || n.channels.length !== s.channels.length)) return 'Pick channels from email, SMS, push, social and web.';   /* P7B-W2 */
    if (s.budgetCap !== undefined && s.budgetCap !== null && !(isNum(s.budgetCap) && s.budgetCap >= 1 && s.budgetCap <= 10000000)) return 'The discount budget is $1 to $10,000,000, or empty for no cap.';
    if (s.priority !== undefined && !(isNum(s.priority) && s.priority >= 1 && s.priority <= 9)) return 'Priority is 1 (first) to 9.';
    if (ctx && ctx.agent) {
      var g = O.guardrail(world, n);
      if (!g.ok) return 'Agents can’t make an offer that takes the margin below your floor (' + g.afterPct + '% against ' + g.floorPct + '%).';
    }
    return null;
  };

  /* ======================= margin guardrail ======================= */
  function products(world) { return (world.catalog && world.catalog.products) || []; }
  function meanOf(list, k) { var s = 0; list.forEach(function (p) { s += p[k] || 0; }); return list.length ? s / list.length : 0; }
  // Typical order: a product's price and margin, else the store's. A real workspace's margin is a setting (the catalog has no cost).
  O.basis = function (world, productId) {
    var st = O.settings(world), ps = products(world), p = null, i;
    for (i = 0; i < ps.length; i++) if (ps[i].id === productId) p = ps[i];
    var real = isReal(world), m, price;
    if (real) m = (isNum(st.typicalMarginPct) ? st.typicalMarginPct : 40) / 100;
    else m = p ? p.margin : (isNum(st.typicalMarginPct) ? st.typicalMarginPct / 100 : meanOf(ps, 'margin') || 0.45);
    price = p && !real ? p.price : (observedAov(world) || meanOf(ps, 'price') || 80);
    return { margin: m, price: price, assumed: real && !isNum(st.typicalMarginPct), product: p ? p.name : null };
  };
  function observedAov(world) {
    var rev = 0, conv = 0;
    ((world.campaigns && world.campaigns.order) || []).forEach(function (id) {
      var m = MC.metrics && MC.metrics.campaign(world, id), c = world.campaigns.byId[id], d = discountFrac(c && c.offer);
      if (m && m.conversions > 0) { rev += m.direct / (1 - d); conv += m.conversions; }
    });
    return conv >= 20 ? rev / conv : 0;
  }
  function discountFrac(tier) { var t = O.TIERS[tier]; return t && t.type === 'percent' ? t.value / 100 : 0; }
  // What one order gives away: list-price share for percent, the amount, the shipping cost, the gift cost.
  O.givenPerOrder = function (world, offer, basis) {
    var st = O.settings(world), b = basis || O.basis(world);
    if (!offer) return 0;
    if (offer.type === 'percent') return b.price * offer.value / 100;
    if (offer.type === 'amount') return Math.min(offer.value, b.price);
    return offer.type === 'freeship' ? st.shippingCost : st.giftCost;
  };
  // guardrail(world, offer, productId?) -> { ok, afterPct, floorPct, given, assumed }
  O.guardrail = function (world, offer, productId) {
    var st = O.settings(world), b = O.basis(world, productId), g = O.givenPerOrder(world, offer, b);
    var after = b.price > 0 ? (b.margin * b.price - g) / (b.price - (offer && (offer.type === 'percent' || offer.type === 'amount') ? g : 0)) : b.margin;
    if (offer && (offer.type === 'freeship' || offer.type === 'gift')) after = (b.margin * b.price - g) / b.price;
    var afterPct = Math.round(after * 100);
    return { ok: afterPct >= st.marginFloorPct, afterPct: afterPct, floorPct: st.marginFloorPct, given: g, beforePct: Math.round(b.margin * 100), assumed: b.assumed };
  };

  /* ======================= codes ======================= */
  var B32 = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  function h32(s, salt) { return U().fnv1a(String(salt) + '|' + s) >>> 0; }
  O.CODE_RE = /^[A-Z0-9][A-Z0-9_-]{2,23}$/;
  O.PREFIX_RE = /^[A-Z0-9]{2,12}$/;
  // The i-th unique code of an offer (sample workspace): PREFIX-XXXXXX, the same every time.
  O.codeFor = function (offer, i) {
    var c = offer.codes || {}, prefix = c.prefix || String(offer.id || 'OFFER').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8) || 'OFFER';
    var a = h32(offer.id + ':' + i, 1), b = h32(offer.id + ':' + i, 2), s = '', k;
    for (k = 0; k < 3; k++) { s += B32[a % 31]; a = Math.floor(a / 31); }
    for (k = 0; k < 3; k++) { s += B32[b % 31]; b = Math.floor(b / 31); }
    return prefix + '-' + s;
  };
  O.codesPreview = function (offer, n) {
    var c = offer.codes || {}, out = [], i;
    if (c.mode === 'shared' && c.shared) return [c.shared];
    if (c.mode === 'unique' && c.where === 'sample') for (i = 0; i < Math.min(n || 5, c.count || 0); i++) out.push(O.codeFor(offer, i));
    return out;
  };
  O.codesErr = function (world, offer, spec) {
    if (!isObj(spec)) return 'Describe the codes.';
    if (spec.mode === 'none') return null;
    if (spec.mode === 'shared') {
      var code = String(spec.shared || '').toUpperCase();
      if (!O.CODE_RE.test(code)) return 'A code is 3 to 24 letters, numbers, dashes or underscores.';
      var other = O.list(world).filter(function (x) { return x.id !== offer.id && x.codes && x.codes.shared === code; })[0];
      if (other) return 'That code is already used by “' + other.name + '”.';
      return null;
    }
    if (spec.mode === 'unique') {
      if (!(spec.count >= 1 && spec.count <= 5000 && Math.floor(spec.count) === spec.count)) return 'Unique codes: pick a count from 1 to 5,000.';
      if (spec.prefix && !O.PREFIX_RE.test(String(spec.prefix).toUpperCase())) return 'The prefix is 2 to 12 letters or numbers.';
      return null;
    }
    return 'Codes are shared or unique.';
  };

  /* ======================= who uses an offer, and what it did ======================= */
  O.legacyTierOf = function (id) { return typeof id === 'string' && id.indexOf('legacy:') === 0 ? id.slice(7) : null; };
  // Campaigns that use the offer. A stored offer: those that reference it. A legacy tier ("legacy:pct15"): old campaigns with that enum.
  O.campaignsOf = function (world, id) {
    var tier = O.legacyTierOf(id), C = world.campaigns, out = [];
    ((C && C.order) || []).forEach(function (cid) {
      var c = C.byId[cid];
      if (!c) return;
      if (tier ? (!c.offerId && c.offer === tier) : c.offerId === id) out.push(c);
    });
    return out;
  };
  // Old-style offers still in use, shown beside the real ones.
  O.legacy = function (world) {
    var out = [];
    sortedKeys(O.TIERS).forEach(function (k) {
      var cs = O.campaignsOf(world, 'legacy:' + k);
      if (cs.length) out.push(assign({ id: 'legacy:' + k, legacy: true, name: O.TIERS[k].label, tier: k, status: 'active', minSpend: 0, caps: { perPerson: 1, total: null }, codes: { mode: 'none' } }, O.TIERS[k]));
    });
    return out;
  };
  function givenOf(world, offer, conv, direct) {
    var b = O.basis(world), st = O.settings(world);
    if (offer.type === 'percent') { var d = offer.value / 100; return direct / (1 - d) * d; }
    if (offer.type === 'amount') return conv * offer.value;
    if (offer.type === 'freeship') return conv * st.shippingCost;
    return conv * st.giftCost + 0 * b.price;
  }
  // results(world, id) -> { campaigns: [{id,name,status,redemptions,revenue,given,reconcile}], redemptions, revenue, given, credited,
  //   incremental, incrementalLo, incrementalHi, lift:{ready,liftPct,lo,hi}, text, cap:{total,left,used} }
  O.results = function (world, id) {
    var offer = O.legacyTierOf(id) ? O.legacy(world).filter(function (x) { return x.id === id; })[0] : O.get(world, id);
    var out = { campaigns: [], redemptions: 0, revenue: 0, given: 0, credited: 0, incremental: null, incrementalLo: null, incrementalHi: null, lift: null, ready: false, text: '', cap: null };
    if (!offer) return out;
    var ready = 0, inc = 0, lo = 0, hi = 0, liftRows = [];
    O.campaignsOf(world, id).forEach(function (c) {
      var m = MC.metrics.campaign(world, c.id);
      if (!m) return;
      var rc = MC.metrics.reconcile(world, { campaignId: c.id }), gv = givenOf(world, offer, m.conversions, m.direct);
      out.campaigns.push({ id: c.id, name: c.name, status: c.status, redemptions: m.conversions, revenue: m.revenue, given: gv, reconcile: rc });
      out.redemptions += m.conversions; out.revenue += m.direct; out.given += gv; out.credited += m.revenue;
      if (rc && rc.ready) { ready++; inc += rc.incremental; lo += rc.incrementalLo; hi += rc.incrementalHi; liftRows.push(rc); }
    });
    if (ready) {
      out.ready = true; out.incremental = inc; out.incrementalLo = lo; out.incrementalHi = hi;
      var best = liftRows.slice().sort(function (a, b) { return b.credited - a.credited; })[0];
      out.lift = { ready: true, liftPct: best.liftPct, lo: best.lo, hi: best.hi, of: out.campaigns.length };
      out.text = money(out.credited, { compact: true }) + ' credited, about ' + money(inc, { compact: true }) + ' of it added by the offer (range ' + money(lo, { compact: true }) + ' to ' + money(hi, { compact: true }) + '), against the ' + MC.metrics.HOLDOUT_LABEL + ' group.';
    } else if (out.campaigns.length) out.text = out.campaigns.some(function (x) { return x.status !== 'draft' && x.status !== 'scheduled'; }) ? 'Not enough held-out people yet to say how much of this the offer added.' : 'No orders yet; the campaigns have not started.';
    else out.text = 'No campaign uses this offer yet.';
    if (offer.caps && isNum(offer.caps.total)) out.cap = { total: offer.caps.total, used: out.redemptions, left: Math.max(0, offer.caps.total - out.redemptions) };
    return out;
  };
  // Problems attaching an offer to a campaign (plain sentences; none means fine).
  O.problems = function (world, offer, c) {
    var out = [];
    if (!offer || !c) return out;
    if (offer.status === 'archived') out.push('This offer is archived.');
    if (!O.sendable(offer)) out.push(O.TIER_NOTE);
    if (offer.segmentId && c.segmentId !== offer.segmentId && (c.include || []).indexOf(offer.segmentId) < 0) {
      var s = world.segments.byId[offer.segmentId];
      out.push('The offer is for ' + (s ? s.name : 'one audience') + ' and this campaign is sent to a different one.');
    }
    if (isNum(offer.startTick) && c.endTick < offer.startTick) out.push('The campaign ends before the offer starts.');
    if (isNum(offer.endTick) && c.startTick > offer.endTick) out.push('The campaign starts after the offer ends.');
    var g = O.guardrail(world, offer, c.productFocus);
    if (!g.ok) out.push('Margin after the offer is about ' + g.afterPct + '%, under your ' + g.floorPct + '% floor.');
    return out;
  };

  /* ======================= forecast: what an offer would add ======================= */
  function audienceOf(world, c) {
    var n = 0, ids = [c.segmentId].concat(c.include || []);
    ids.forEach(function (id) { var s = id && world.segments.byId[id]; if (s && isNum(s.count)) n += s.count; });
    return n;
  }
  O.audienceOf = audienceOf;
  function liftOf(tier) {
    var K = MC.sim && MC.sim.CONST;
    return K && K.offerLift ? (K.offerLift[tier] || 0) : (MC.copy && MC.copy.OFFER_LIFT ? (MC.copy.OFFER_LIFT[tier] || 0) : 0);
  }
  // History: completed campaigns (and live ones past half way, scaled up) with conversions per person in the audience.
  function history(world, now) {
    var rows = [];
    ((world.campaigns && world.campaigns.order) || []).forEach(function (id) {
      var c = world.campaigns.byId[id];
      if (!c || c.program || c.status === 'draft' || c.status === 'scheduled') return;
      var m = MC.metrics.campaign(world, id), aud = audienceOf(world, c), dur = Math.max(1, c.endTick - c.startTick), f = c.status === 'completed' ? 1 : Math.min(1, Math.max(0, (now - c.startTick) / dur));
      if (!m || aud < 100 || f < 0.5 || !(m.sent > 0)) return;
      rows.push({ id: id, tier: c.offer || 'none', aud: aud, conv: m.conversions / f });
    });
    return rows;
  }
  // multipliers(world, hist) -> { mult: {tier: {mid, lo, hi}}, basis: 'model'|'history' } or null when a real workspace has no comparison yet.
  function multipliers(world, hist) {
    var out = {};
    if (!isReal(world)) {
      O.TIER_ORDER.forEach(function (t) { var L = liftOf(t); out[t] = { mid: Math.exp(L), lo: Math.exp(L * 0.6), hi: Math.exp(L * 1.4) }; });
      return { mult: out, basis: 'model' };
    }
    var by = {};
    hist.forEach(function (r) { var b = by[r.tier] || (by[r.tier] = { aud: 0, conv: 0 }); b.aud += r.aud; b.conv += r.conv; });
    var base = by.none;
    if (!base || base.conv < 10) return null;
    out.none = { mid: 1, lo: 1, hi: 1 };
    var any = false;
    sortedKeys(by).forEach(function (t) {
      if (t === 'none') return;
      var b = by[t];
      if (b.conv < 10) return;
      var m = (b.conv / b.aud) / (base.conv / base.aud), se = Math.sqrt(1 / b.conv + 1 / base.conv);
      out[t] = { mid: m, lo: m * Math.exp(-1.28 * se), hi: m * Math.exp(1.28 * se) };
      any = true;
    });
    return any ? { mult: out, basis: 'history' } : null;
  }
  // forecast(world, campaignId) ->
  //  { ok, reason?, audience, noun, basis, options: [{ key, label, offer, orders:{mid,lo,hi}|null, extra, given, net, margin, floorOk }], current, best, text }
  O.forecast = function (world, cid) {
    var c = world.campaigns.byId[cid], res = { ok: false, reason: '', options: [] };
    if (!c) { res.reason = 'That campaign no longer exists.'; return res; }
    var now = world.meta.tick, hist = history(world, now), aud = audienceOf(world, c);
    res.audience = aud; res.noun = c.goal && c.goal.type === 'reactivation' ? 'win-backs' : 'extra orders';
    var totalConv = 0, totalAud = 0, totalAdj = 0;
    var M = multipliers(world, hist);
    if (!hist.length || !M) { res.reason = isReal(world) ? 'Not enough past campaigns with and without an offer to estimate what one would add. The offer is still measured against the held-out group once it runs.' : 'No finished campaign to learn from yet.'; return res; }
    hist.forEach(function (r) { var mu = (M.mult[r.tier] || M.mult.none || { mid: 1 }).mid; totalConv += r.conv; totalAud += r.aud; totalAdj += r.conv / mu; });
    var r0 = totalAdj / totalAud, se = Math.sqrt(1 / Math.max(1, totalConv) + 0.15 * 0.15);
    var b = O.basis(world, c.productFocus), q = Math.round(1.28 * se * 1000) / 1000;
    var base = { mid: aud * r0, lo: aud * r0 * (1 - q), hi: aud * r0 * (1 + q) };
    var cur = c.offer || 'none';
    res.basis = M.basis; res.current = cur;
    O.TIER_ORDER.forEach(function (key) {
      var mu = M.mult[key], offer = O.TIERS[key] ? { type: O.TIERS[key].type, value: O.TIERS[key].value } : null, row = { key: key, label: key === 'none' ? 'No offer' : O.TIERS[key].label, offer: offer, orders: null, extra: null, given: null, net: null, margin: null, floorOk: true };
      if (!mu) { res.options.push(row); return; }
      row.orders = { mid: base.mid * mu.mid, lo: base.lo * mu.lo, hi: base.hi * mu.hi };
      row.extra = { mid: base.mid * (mu.mid - 1), lo: base.lo * (mu.lo - 1), hi: base.hi * (mu.hi - 1) };
      var g = O.givenPerOrder(world, offer, b);
      row.given = { mid: row.orders.mid * g, lo: row.orders.lo * g, hi: row.orders.hi * g };
      var pm = b.price * b.margin;
      row.net = { mid: row.extra.mid * pm - row.orders.mid * g, lo: row.extra.lo * pm - row.orders.hi * g, hi: row.extra.hi * pm - row.orders.lo * g };
      if (key !== 'none') { var gr = O.guardrail(world, offer, c.productFocus); row.margin = gr.afterPct; row.floorOk = gr.ok; }
      res.options.push(row);
    });
    res.ok = true;
    var curRow = res.options.filter(function (x) { return x.key === cur; })[0];
    var best = null;
    res.options.forEach(function (x) { if (!x.net || !x.floorOk) return; if (!best || x.net.mid > best.net.mid) best = x; });
    // Compare with what the campaign has now; only suggest a change that is worth a decision.
    if (best && curRow && curRow.net && best.key !== cur && best.net.mid - curRow.net.mid >= Math.max(150, Math.abs(curRow.net.mid) * 0.1)) res.best = best; else res.best = null;
    res.curRow = curRow || null;
    return res;
  };

  // suggestions(world) -> [{ campaignId, forecast, best }] for draft and scheduled campaigns where a different offer would do clearly better.
  O.suggestions = function (world) {
    var out = [], D = (world.offers && world.offers.declined) || {};
    ((world.campaigns && world.campaigns.order) || []).forEach(function (id) {
      var c = world.campaigns.byId[id];
      if (!c || c.program || (c.status !== 'draft' && c.status !== 'scheduled') || D[id]) return;
      var f = O.forecast(world, id);
      if (f.ok && f.best) out.push({ campaignId: id, forecast: f, best: f.best, gain: f.best.net.mid - (f.curRow ? f.curRow.net.mid : 0) });
    });
    out.sort(function (a, b) { return (b.gain - a.gain) || (a.campaignId < b.campaignId ? -1 : 1); });
    return out;
  };

  // The existing active offer with exactly this type and value, if any (so approving twice does not pile up copies).
  O.findTier = function (world, key) {
    var t = O.TIERS[key], hit = null;
    if (!t) return null;
    O.list(world).forEach(function (o) { if (!hit && o.status !== 'archived' && o.type === t.type && o.value === t.value && !o.segmentId && !(o.minSpend > 0)) hit = o; });
    return hit;
  };
  // The actions that put a tier on a campaign (offer/create unless one exists, then campaign/setOffer). Used by the decision card.
  O.applyActions = function (world, cid, key) {
    var t = O.TIERS[key], ex = O.findTier(world, key), c = world.campaigns.byId[cid];
    if (!t) return { create: null, offerId: null, clear: true };
    var acts = [];
    if (!ex) {
      acts.push({ type: 'offer/create', payload: { offer: { name: t.label, type: t.type, value: t.value, status: 'active', minSpend: 0, caps: { perPerson: 1, total: null },
        segmentId: c && c.segmentId || null, stock: '' } } });
    }
    return { create: acts[0] || null, offerId: ex ? ex.id : null };
  };

  /* ======================= real workspace: the backend's codes and redemptions ======================= */
  var live = {};   // offerId -> { at, codes, redemptions } (display only, never in the world)
  O.live = function (id) { return live[id] || null; };
  O.fetchLive = function (id) {
    if (!MC.api || !MC.api.isReal || !MC.api.isReal()) return Promise.resolve(null);
    return Promise.all([MC.api.get('/api/offers/' + encodeURIComponent(id) + '/redemptions'), MC.api.get('/api/offers/' + encodeURIComponent(id) + '/codes', { limit: 5 }).catch(function () { return null; })])
      .then(function (r) { live[id] = { redemptions: r[0], codes: r[1] }; return live[id]; }, function () { return null; });
  };
  // Makes the codes on the backend and returns what to log: { mode, shared, prefix, count, where, note }.
  O.createRemote = function (offer, spec) {
    var body = { offer: { name: offer.name, type: offer.type, value: offer.value, minSpend: offer.minSpend, usageLimit: offer.caps && offer.caps.total || undefined, oncePerCustomer: !(offer.caps && offer.caps.perPerson > 1),
      startsAt: isNum(offer.startTick) && MC.real && MC.real.isoAt ? MC.real.isoAt(offer.startTick) : undefined, endsAt: isNum(offer.endTick) && MC.real && MC.real.isoAt ? MC.real.isoAt(offer.endTick) : undefined },
      mode: spec.mode, code: spec.shared, prefix: spec.prefix, count: spec.count };
    return MC.api.post('/api/offers/' + encodeURIComponent(offer.id) + '/codes', body).then(function (r) {
      return { mode: spec.mode, shared: spec.mode === 'shared' ? r.sample[0] : null, prefix: spec.prefix || null, count: r.total, where: r.where,
        note: r.where === 'shopify' ? 'Created in Shopify as a discount.' : (r.shopify && r.shopify.status === 'failed' ? 'Stored here; Shopify did not accept them (' + r.shopify.error + ').' : (r.shopify && r.shopify.status === 'skipped' ? r.shopify.note : 'Stored here. Connect Shopify to create them in your store.')) };
    });
  };
})();
