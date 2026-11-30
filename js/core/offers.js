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
  O.TYPES = ['percent', 'amount', 'freeship', 'gift', 'bogo', 'threshold', 'tiered' /* P8-F */];
  O.TYPE_LABEL = { percent: 'Percent off', amount: 'Amount off', freeship: 'Free shipping', gift: 'Free gift', bogo: 'Buy some, get some free', threshold: 'Spend over an amount', tiered: 'Tiers by spend' /* P8-F */ };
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

  /* P8-F: any offer can go on a message. The simulator keeps its four tested depths and buckets everything else to the nearest one
     (O.enumFor); O.exact says whether that bucket is the offer itself, and the forecast says so when it is not. */
  O.exact = function (offer) {
    if (!offer) return true;
    return offer.type === 'freeship' || offer.type === 'gift' || (offer.type === 'percent' && (offer.value === 15 || offer.value === 25) && !offer.firstOrder);
  };
  O.enumFor = function (offer) {
    if (!offer) return 'none';
    if (offer.type === 'freeship') return 'freeship';
    if (offer.type === 'gift') return 'gift';
    var eq = O.equivPct(offer, 80);
    return eq < 20 ? 'pct15' : 'pct25';
  };
  O.sendable = function (offer) { return !!offer; };
  O.TIER_NOTE = 'Any offer can go on a message. Depths the simulator has not tested (anything but 15% or 25% off, free shipping or a free gift) are modelled as the nearest tested depth, and the forecast range is wider.';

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
      type: type, value: type === 'freeship' || type === 'gift' || type === 'bogo' || type === 'tiered' ? 0 : (isNum(s.value) ? s.value : 0),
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
      /* P8-F: buy some get some, spend thresholds, tiers, first order only */
      buy: isNum(s.buy) && s.buy >= 1 && s.buy <= 5 ? Math.round(s.buy) : 2, get: isNum(s.get) && s.get >= 1 && s.get <= 5 ? Math.round(s.get) : 1,
      getPct: isNum(s.getPct) && s.getPct >= 10 && s.getPct <= 100 ? Math.round(s.getPct) : 100,
      thresholdKind: s.thresholdKind === 'percent' ? 'percent' : 'amount', tierKind: s.tierKind === 'amount' ? 'amount' : 'percent',
      tiers: Array.isArray(s.tiers) ? s.tiers.filter(function (t) { return t && isNum(t.spend) && isNum(t.off); }).map(function (t) { return { spend: t.spend, off: t.off }; }).sort(function (a, b) { return a.spend - b.spend; }).slice(0, 4) : [],
      firstOrder: s.firstOrder === true, product: typeof s.product === 'string' ? s.product.trim().slice(0, 60) : '',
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
    if (o.type === 'bogo') return 'Buy ' + (o.buy || 2) + ' get ' + (o.get || 1) + (o.getPct === undefined || o.getPct >= 100 ? ' free' : ' at ' + o.getPct + '% off');
    if (o.type === 'threshold') return (o.thresholdKind === 'percent' ? o.value + '%' : '$' + o.value) + ' off orders over $' + (o.minSpend || 0);
    if (o.type === 'tiered') return (o.tiers || []).map(function (t) { return (o.tierKind === 'amount' ? '$' + t.off : t.off + '%') + ' off $' + t.spend; }).join(', ') || 'Tiered offer';
    return o.type === 'freeship' ? 'Free shipping' : 'Free gift';
  };
  O.describe = function (o) {
    var bits = [O.label(o)];
    if (o.minSpend > 0 && o.type !== 'threshold') bits.push('over ' + money(o.minSpend));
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
    /* P8-F */
    if (n.type === 'bogo') { if (!(isNum(s.buy) && s.buy >= 1 && s.buy <= 5 && isNum(s.get) && s.get >= 1 && s.get <= 5)) return 'Buy 1 to 5 and get 1 to 5.'; if (s.getPct !== undefined && !(isNum(s.getPct) && s.getPct >= 10 && s.getPct <= 100)) return 'The free items are 10 to 100 percent off.'; }
    if (n.type === 'threshold') {
      if (!(n.minSpend > 0)) return 'Say how much a person must spend.';
      if (n.thresholdKind === 'percent' ? !(n.value >= 1 && n.value <= 70) : !(n.value > 0 && n.value < n.minSpend)) return n.thresholdKind === 'percent' ? 'A percent threshold offer is 1 to 70.' : 'The amount off must be above $0 and less than the spend it needs.';
    }
    if (n.type === 'tiered') {
      if (!(n.tiers.length >= 2 && n.tiers.length <= 4) || (Array.isArray(s.tiers) && s.tiers.length !== n.tiers.length)) return 'A tiered offer has 2 to 4 tiers, each with a spend and a discount.';
      for (var q = 0; q < n.tiers.length; q++) { var t = n.tiers[q]; if (!(t.spend > 0) || !(t.off > 0) || (n.tierKind === 'percent' ? t.off > 70 : t.off >= t.spend) || (q && t.spend === n.tiers[q - 1].spend)) return 'Each tier needs a higher spend than the one before and a sensible discount.'; }
    }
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
  /* P8-F: the order an offer is worked out on: a bundle is several items, a threshold needs its minimum, a tiered offer uses its middle tier. */
  O.orderPrice = function (offer, b) {
    var p = b.price;
    if (!offer) return p;
    if (offer.type === 'bogo') return (offer.buy + offer.get) * p;
    if (offer.type === 'threshold') return Math.max(p, offer.minSpend || 0);
    if (offer.type === 'tiered' && offer.tiers && offer.tiers.length) return Math.max(p, offer.tiers[offer.tiers.length >> 1].spend);
    return p;
  };
  // The discount as a share of the order, so any offer can be compared with the tested depths.
  O.equivPct = function (offer, price) {
    if (!offer) return 0;
    var p = price || 80;
    if (offer.type === 'percent') return offer.value;
    if (offer.type === 'amount') return Math.min(70, offer.value / p * 100);
    if (offer.type === 'bogo') return (offer.get * (offer.getPct || 100) / 100) / (offer.buy + offer.get) * 100;
    if (offer.type === 'threshold') return offer.thresholdKind === 'percent' ? offer.value : Math.min(70, offer.value / Math.max(p, offer.minSpend || p) * 100);
    if (offer.type === 'tiered' && offer.tiers && offer.tiers.length) { var t = offer.tiers[offer.tiers.length >> 1]; return offer.tierKind === 'percent' ? t.off : Math.min(70, t.off / t.spend * 100); }
    return 0;
  };
  O.givenPerOrder = function (world, offer, basis) {
    var st = O.settings(world), b = basis || O.basis(world);
    if (!offer) return 0;
    if (offer.type === 'percent') return b.price * offer.value / 100;
    if (offer.type === 'amount') return Math.min(offer.value, b.price);
    if (offer.type === 'bogo' || offer.type === 'threshold' || offer.type === 'tiered') return O.orderPrice(offer, b) * O.equivPct(offer, b.price) / 100;
    return offer.type === 'freeship' ? st.shippingCost : st.giftCost;
  };
  // guardrail(world, offer, productId?) -> { ok, afterPct, floorPct, given, assumed }
  O.guardrail = function (world, offer, productId) {
    var st = O.settings(world), b = O.basis(world, productId), g = O.givenPerOrder(world, offer, b);
    var op = O.orderPrice(offer, b), reduces = offer && offer.type !== 'freeship' && offer.type !== 'gift';
    var after = op > 0 ? (b.margin * op - g) / (op - (reduces ? g : 0)) : b.margin;
    if (offer && (offer.type === 'freeship' || offer.type === 'gift')) after = (b.margin * b.price - g) / b.price;
    var afterPct = Math.round(after * 100);
    return { ok: afterPct >= st.marginFloorPct, afterPct: afterPct, floorPct: st.marginFloorPct, given: g, beforePct: Math.round(b.margin * 100), assumed: b.assumed };
  };

  /* ======================= P8-F: previews, worked examples, and what the send path uses ======================= */
  // One plain sentence: "Buy 2 get 1 free on trail socks; once per customer".
  O.sentence = function (o) {
    if (!o) return '';
    var s = O.label(o) + (o.product ? ' on ' + o.product : '');
    if (o.minSpend > 0 && o.type !== 'threshold' && o.type !== 'tiered') s += ' over ' + money(o.minSpend);
    if (o.firstOrder) s += ' for a first order';
    var pp = o.caps && o.caps.perPerson;
    return s + '; ' + (pp === 1 ? 'once per customer' : 'up to ' + pp + ' times per customer');
  };
  // worked(world, offer) -> { orderPrice, pays, saves, afterPct, floorOk, text } on the typical order, with a price.
  O.worked = function (world, o) {
    var b = O.basis(world), op = O.orderPrice(o, b), g = O.givenPerOrder(world, o, b), gr = O.guardrail(world, o);
    var pays = o.type === 'freeship' || o.type === 'gift' ? op : op - g, what;
    if (o.type === 'bogo') what = 'On ' + (o.buy + o.get) + ' items at ' + money(b.price) + ' (' + money(op) + '), the ' + (o.get === 1 ? 'free one' : o.get + ' free ones') + (o.getPct < 100 ? ' at ' + o.getPct + '% off' : '') + ' take ' + money(g) + ' off, so they pay ' + money(pays) + '.';
    else if (o.type === 'freeship') what = 'On a ' + money(op) + ' order, shipping (about ' + money(g) + ') is on you.';
    else if (o.type === 'gift') what = 'On a ' + money(op) + ' order, the gift costs you about ' + money(g) + '.';
    else if (o.type === 'tiered') what = 'On a ' + money(op) + ' order (the middle tier), they save ' + money(g) + ' and pay ' + money(pays) + '.';
    else what = 'On a ' + money(op) + ' order they save ' + money(g) + ' and pay ' + money(pays) + '.';
    return { orderPrice: op, pays: pays, saves: g, afterPct: gr.afterPct, floorPct: gr.floorPct, floorOk: gr.ok, text: what + ' Margin after the offer: about ' + gr.afterPct + '%' + (gr.ok ? '.' : ', under your ' + gr.floorPct + '% floor.') };
  };
  // Lift on the odds of ordering after a click, by depth: the simulator's tested points joined by lines.
  var LIFT_PTS = [[0, 0], [15, 0.30], [25, 0.45], [70, 0.60]];
  O.liftAt = function (pct) {
    for (var i = 1; i < LIFT_PTS.length; i++) if (pct <= LIFT_PTS[i][0]) { var a = LIFT_PTS[i - 1], c = LIFT_PTS[i]; return a[1] + (c[1] - a[1]) * (pct - a[0]) / (c[0] - a[0]); }
    return LIFT_PTS[LIFT_PTS.length - 1][1];
  };
  function fxOf(world, o) {
    var K = MC.sim && MC.sim.CONST || { offerLift: { freeship: 0.15, gift: 0.10 } };
    if (o.type === 'freeship') return { lift: K.offerLift.freeship, disc: 0 };
    if (o.type === 'gift') return { lift: K.offerLift.gift, disc: 0 };
    var eq = O.equivPct(o, 80), lift = O.liftAt(eq) * (o.firstOrder ? 0.9 : 1) * (o.type === 'threshold' ? 0.9 : 1);
    return { lift: lift, disc: Math.min(0.6, eq / 100) };
  }
  // sendEffect(world, campaign) -> null (the old four-value path is exact) or { lift, disc, offers: [ids], winner } after stacking rules:
  // overlapping active offers on the same people, channel and dates either add (both stackable, stacking allowed) or the winner alone applies.
  O.sendEffect = function (world, c) {
    if (!c || !c.offerId) return null;
    var o = O.get(world, c.offerId);
    if (!o) return null;
    var sig = world.meta.tick + '|' + O.stacking(world) + '|' + ((world.offers && world.offers.order) || []).map(function (id) { var x = world.offers.byId[id]; return id + (x ? x.ver + x.status : ''); }).join(',');
    var cache = world._ofx;
    if (!cache || cache.sig !== sig) cache = world._ofx = { sig: sig, v: {} };
    var key = c.id;
    if (cache.v[key] !== undefined) return cache.v[key];
    var set = [o];
    O.list(world).forEach(function (x) {
      if (x.id === o.id || x.status !== 'active' || o.status === 'archived' || !O.overlaps(o, x)) return;
      var r = O.stack(world, o, x);
      if (r.together) set.push(x); else if (r.winner && r.winner.id === x.id) set = [x];
    });
    var out = null;
    if (!(set.length === 1 && set[0].id === o.id && O.exact(o))) {
      var lift = 0, disc = 0;
      set.forEach(function (x) { var f = fxOf(world, x); lift += f.lift; disc += f.disc; });
      out = { lift: Math.min(0.8, lift), disc: Math.min(0.6, disc), offers: set.map(function (x) { return x.id; }), winner: set.length === 1 ? set[0].id : null };
    }
    cache.v[key] = out;
    return out;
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
    if (offer.type === 'bogo' || offer.type === 'threshold' || offer.type === 'tiered') return conv * O.givenPerOrder(world, offer, b);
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
    out = out.concat(O.channelProblems(world, offer, c));   /* P7B-W2 */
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
    /* P8-F: an offer depth the simulator has not tested is modelled as the nearest tested depth, with a wider range */
    var co = c.offerId ? O.get(world, c.offerId) : null;
    if (co && !O.exact(co)) {
      var nk = O.enumFor(co), nm = M.mult[nk];
      if (nm) {
        var sp = 1.6, g2 = O.givenPerOrder(world, co, b), mid = nm.mid, lo = Math.max(1, mid - (mid - nm.lo) * sp), hi = mid + (nm.hi - mid) * sp;
        res.custom = { key: 'custom', label: O.label(co), nearest: nk, widen: sp, orders: { mid: base.mid * mid, lo: base.lo * lo, hi: base.hi * hi }, extra: { mid: base.mid * (mid - 1), lo: base.lo * (lo - 1), hi: base.hi * (hi - 1) }, given: g2,
          note: 'Modelled as ' + (O.TIERS[nk] ? O.TIERS[nk].label : nk) + ', the nearest depth tested, so the range is ' + Math.round((sp - 1) * 100) + '% wider.' };
      }
    }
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

  /* ======================= P7B-W2: code pools, stacking, channel rules, discount budget caps, fraud signals, the offer calendar ======================= */
  // Where an offer may be used, in words.
  O.channelsText = function (o) { return o && o.channels && o.channels.length ? o.channels.map(function (c) { return (MC.CH.LABEL[c] || c).toLowerCase(); }).join(' and ') : 'every channel'; };
  O.stacking = function (world) { var m = world && world.offers && world.offers.stacking; return m === 'allow' ? 'allow' : 'best'; };
  O.STACK_WORDS = { best: 'One offer applies: the larger discount wins', allow: 'Offers marked “can combine” apply together' };

  /* ---- code pools: import a list of codes, export any offer’s codes ---- */
  O.pool = function (world, id) { var P = world && world.offers && world.offers.pools; return (P && P[id]) || null; };
  // Reads pasted CSV or a plain list: an optional "code" header, one code a line (or the first column). -> { good, bad:[{code, why}] }
  O.parseCodes = function (world, offerId, text) {
    var lines = String(text || '').split(/\r?\n/), good = [], bad = [], seen = {}, taken = {}, first = true;
    O.list(world).forEach(function (o) { if (o.id === offerId) return; if (o.codes && o.codes.shared) taken[o.codes.shared] = o.name; var pl = O.pool(world, o.id); if (pl) pl.codes.forEach(function (c) { taken[c] = o.name; }); });
    lines.forEach(function (ln) {
      var cell = ln.split(',')[0].replace(/^["'\s]+|["'\s]+$/g, '');
      if (!cell) return;
      if (first && /^code(s)?$/i.test(cell)) { first = false; return; }
      first = false;
      var c = cell.toUpperCase();
      if (!O.CODE_RE.test(c)) { bad.push({ code: cell.slice(0, 30), why: 'not 3 to 24 letters, numbers, dashes or underscores' }); return; }
      if (seen[c]) { bad.push({ code: c, why: 'listed twice' }); return; }
      if (taken[c]) { bad.push({ code: c, why: 'already used by “' + taken[c] + '”' }); return; }
      seen[c] = 1; good.push(c);
    });
    return { good: good, bad: bad };
  };
  // Every code the app knows for an offer: an imported pool, or the sample's derived unique codes. { rows:[code], source, note }
  O.codeList = function (world, id) {
    var o = O.get(world, id), pl = O.pool(world, id);
    if (!o) return { rows: [], source: 'none', note: '' };
    if (pl) return { rows: pl.codes.slice(), source: 'pool', note: 'Imported list.' };
    var c = o.codes || {};
    if (c.mode === 'shared' && c.shared) return { rows: [c.shared], source: 'shared', note: 'One shared code.' };
    if (c.mode === 'unique' && c.where === 'sample') { var r = [], i; for (i = 0; i < (c.count || 0); i++) r.push(O.codeFor(o, i)); return { rows: r, source: 'derived', note: 'Worked out from the offer, the same every time.' }; }
    if (c.mode === 'unique') return { rows: [], source: 'remote', note: 'These codes live on your backend or in your store; only the first few are listed there.' };
    return { rows: [], source: 'none', note: 'This offer has no codes.' };
  };
  function cell(x) { x = String(x); return /[",\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; }
  O.codesCsv = function (world, id) {
    var o = O.get(world, id), l = O.codeList(world, id);
    return ['code,offer'].concat(l.rows.map(function (c) { return cell(c) + ',' + cell(o ? o.name : ''); })).join('\r\n') + '\r\n';
  };
  O.poolLeft = function (world, id) {
    var l = O.codeList(world, id), res = O.results(world, id), o = O.get(world, id), single = !o || !o.caps || o.caps.perPerson === 1;
    return { total: l.rows.length, used: res.redemptions, left: single && l.source !== 'shared' ? Math.max(0, l.rows.length - res.redemptions) : null };
  };

  /* ---- stacking and channel rules ---- */
  function openWindow(o) { return { from: isNum(o.startTick) ? o.startTick : -Infinity, to: isNum(o.endTick) ? o.endTick : Infinity }; }
  function sharedChannels(a, b) {
    var all = MC.CH.ALL, ca = a.channels && a.channels.length ? a.channels : all, cb = b.channels && b.channels.length ? b.channels : all;
    return ca.filter(function (c) { return cb.indexOf(c) >= 0; });
  }
  // Do two offers reach the same people on the same channel at the same time? (Different audiences are treated as separate.)
  O.overlaps = function (a, b) {
    var wa = openWindow(a), wb = openWindow(b);
    if (!(wa.from < wb.to && wb.from < wa.to)) return false;
    if (a.segmentId && b.segmentId && a.segmentId !== b.segmentId) return false;
    return sharedChannels(a, b).length > 0;
  };
  function giveOf(world, o) { return O.givenPerOrder(world, o, O.basis(world)); }
  // stack(world, a, b) -> { overlap, together, winner, loser, why }  (the answer shown before anything is saved)
  O.stack = function (world, a, b) {
    if (!O.overlaps(a, b)) return { overlap: false, together: false, winner: null, loser: null, why: 'They never apply to the same people on the same channel at the same time.' };
    var ga = giveOf(world, a), gb = giveOf(world, b), ex = a.exclusive || b.exclusive, chs = sharedChannels(a, b).map(function (c) { return (MC.CH.LABEL[c] || c).toLowerCase(); }).join(' and ');
    if (!ex && a.stackable && b.stackable && O.stacking(world) === 'allow') {
      var bs = O.basis(world), after = bs.price > 0 ? Math.round((bs.margin * bs.price - (ga + gb)) / bs.price * 100) : null, fl = O.settings(world).marginFloorPct;
      return { overlap: true, together: true, winner: null, loser: null, marginAfter: after, floorOk: after === null || after >= fl,
        why: 'Both apply together on ' + chs + ', giving away about ' + money(ga + gb) + ' an order' + (after !== null ? ' (margin about ' + after + '%' + (after < fl ? ', under your ' + fl + '% floor' : '') + ')' : '') + '.' };
    }
    var pa = a.priority || 5, pb = b.priority || 5, win, why;
    if (ex && pa !== pb) { win = pa < pb ? a : b; why = (a.exclusive ? a.name : b.name) + ' is exclusive on ' + chs + ', so the higher priority (' + win.name + ') applies and the other does not.'; }
    else if (ga !== gb) { win = ga > gb ? a : b; why = 'One offer applies on ' + chs + ': the larger discount wins. ' + win.name + ' gives about ' + money(Math.max(ga, gb)) + ' an order against ' + money(Math.min(ga, gb)) + '.'; }
    else if (pa !== pb) { win = pa < pb ? a : b; why = 'They give the same, so the higher priority (' + win.name + ') applies.'; }
    else { win = a.name <= b.name ? a : b; why = 'They give the same and share a priority, so ' + win.name + ' applies (first by name). Set a priority to choose.'; }
    return { overlap: true, together: false, winner: win, loser: win === a ? b : a, why: why };
  };
  // Against every other offer that is not archived: [{ other, result }] for those that overlap.
  O.stackReport = function (world, offer) {
    var out = [];
    O.list(world).forEach(function (o) {
      if (o.status === 'archived' || o.id === offer.id) return;
      var r = O.stack(world, offer, o);
      if (r.overlap) out.push({ other: o, result: r });
    });
    return out;
  };
  // A campaign's offer against the rules: channel limits and any overlap with another live offer.
  O.channelProblems = function (world, offer, c) {
    var out = [];
    if (offer && offer.channels && offer.channels.length && c) {
      var off = c.channels.filter(function (ch) { return offer.channels.indexOf(ch) < 0; });
      if (off.length) out.push('“' + offer.name + '” is for ' + O.channelsText(offer) + ' only; this campaign also sends on ' + off.map(function (x) { return (MC.CH.LABEL[x] || x).toLowerCase(); }).join(' and ') + '.');
    }
    return out;
  };

  /* ---- discount-spend budget caps (the Budget Pacer guards them) ---- */
  O.capState = function (world, id) {
    var o = O.get(world, id);
    if (!o || !isNum(o.budgetCap) || !(o.budgetCap > 0)) return { cap: null, spent: 0, pct: 0, level: 'none' };
    var spent = O.results(world, id).given, pct = spent / o.budgetCap;
    return { cap: o.budgetCap, spent: spent, pct: pct, level: pct >= 1 ? 'over' : (pct >= 0.8 ? 'near' : 'ok') };
  };
  O.capsOver = function (world) {
    return O.list(world).filter(function (o) { return o.status === 'active'; }).map(function (o) { return { offer: o, cap: O.capState(world, o.id) }; })
      .filter(function (x) { return x.cap.level === 'near' || x.cap.level === 'over'; });
  };

  /* ---- redemption fraud signals: shared-code abuse (the Data & Deliverability Steward flags them) ---- */
  function dailyConversions(world, cids) {
    var f = MC.F, days = (world.metrics && world.metrics.days) || [], out = [];
    days.forEach(function (e) { var n = 0; cids.forEach(function (cid) { var cd = e.c && e.c[cid]; if (cd && cd.tot) n += cd.tot[f.CONV] || 0; }); if (n > 0) out.push({ day: e.day, n: n }); });
    return out;
  };
  // fraud(world, id) -> { level: 'none'|'watch'|'high', signals:[{id, level, text}], text }
  O.fraud = function (world, id) {
    var o = O.get(world, id), out = { level: 'none', signals: [], text: '' };
    if (!o) return out;
    var coded = (o.codes && o.codes.mode !== 'none') || !!O.pool(world, id);
    if (!coded) { out.text = 'This offer has no codes, so there is no code to misuse.'; return out; }
    var res = O.results(world, id), used = res.redemptions, cs = O.campaignsOf(world, id), aud = 0;
    cs.forEach(function (c) { aud += audienceOf(world, c); });
    if (o.segmentId && world.segments.byId[o.segmentId] && isNum(world.segments.byId[o.segmentId].count)) aud = world.segments.byId[o.segmentId].count;
    var perPerson = (o.caps && o.caps.perPerson) || 1;
    if (o.codes && o.codes.mode === 'shared' && aud > 0 && used >= 20 && used > aud * perPerson)
      out.signals.push({ id: 'over-audience', level: 'high', text: 'The shared code was used ' + num(used) + ' times, more than the ' + num(aud * perPerson) + ' uses its ' + num(aud) + ' people are allowed. It has probably left the audience it was made for.' });
    if (o.codes && o.codes.mode === 'shared' && used >= 30) {
      var series = dailyConversions(world, cs.map(function (c) { return c.id; })), tot = 0, top = 0;
      series.forEach(function (d) { tot += d.n; if (d.n > top) top = d.n; });
      if (series.length >= 4 && tot >= 30 && top / tot >= 0.6) out.signals.push({ id: 'burst', level: 'watch', text: Math.round(top / tot * 100) + '% of the uses came on a single day. A code posted on a coupon site looks like this.' });
    }
    if (o.caps && isNum(o.caps.total) && o.caps.total > 0 && isNum(o.startTick) && isNum(o.endTick) && o.endTick > o.startTick && used >= o.caps.total * 0.8 && world.meta.tick < o.startTick + (o.endTick - o.startTick) / 2)
      out.signals.push({ id: 'cap-burn', level: 'watch', text: 'Over 80% of the total uses are gone before the offer is half way through its dates.' });
    var lv = O.live(id);
    if (lv && lv.redemptions && lv.redemptions.hasCodes && o.codes && o.codes.mode === 'unique' && lv.redemptions.redemptions > (lv.redemptions.codesUsed || 0) * perPerson)
      out.signals.push({ id: 'reuse', level: 'high', text: 'Your store shows ' + num(lv.redemptions.redemptions) + ' orders on ' + num(lv.redemptions.codesUsed || 0) + ' different one-per-person codes. Some codes were used more than once.' });
    out.level = out.signals.some(function (s) { return s.level === 'high'; }) ? 'high' : (out.signals.length ? 'watch' : 'none');
    out.text = out.signals.length ? out.signals[0].text : (used ? 'No sign of misuse in ' + num(used) + ' uses.' : 'No uses yet.');
    return out;
  };
  O.fraudAll = function (world) {
    return O.list(world).map(function (o) { return { offer: o, fraud: O.fraud(world, o.id) }; }).filter(function (x) { return x.fraud.level !== 'none'; });
  };

  /* ---- the offer calendar ---- */
  // calendar(world) -> { fromDay, toDay, rows:[{ offer, startDay, endDay|null, campaigns:[{id,name,startDay,endDay}], clashes:[{other, result}], cap }] }
  O.calendar = function (world, opt) {
    opt = opt || {};
    var today = Math.floor(world.meta.tick / 24), from = isNum(opt.fromDay) ? opt.fromDay : today - 14, to = isNum(opt.toDay) ? opt.toDay : today + 77, rows = [];
    O.list(world).forEach(function (o) {
      if (o.status === 'archived' && !opt.archived) return;
      var s = isNum(o.startTick) ? Math.floor(o.startTick / 24) : null, e = isNum(o.endTick) ? Math.floor((o.endTick - 1) / 24) : null;
      var cs = O.campaignsOf(world, o.id).map(function (c) { return { id: c.id, name: c.name, startDay: Math.floor(c.startTick / 24), endDay: Math.floor((c.endTick - 1) / 24) }; });
      var sd = s !== null ? s : (cs.length ? Math.min.apply(null, cs.map(function (c) { return c.startDay; })) : today), ed = e !== null ? e : (cs.length ? Math.max.apply(null, cs.map(function (c) { return c.endDay; })) : null);
      if (ed !== null && ed < from) return;
      if (sd > to) return;
      rows.push({ offer: o, startDay: sd, endDay: ed, openEnded: e === null, campaigns: cs, clashes: O.stackReport(world, o).filter(function (x) { return !x.result.together; }), cap: O.capState(world, o.id) });
    });
    rows.sort(function (a, b) { return a.startDay - b.startDay || (a.offer.id < b.offer.id ? -1 : 1); });
    return { fromDay: from, toDay: to, today: today, rows: rows };
  };

  /* ---- offer decisions as cards in Approvals: the Campaign Manager proposes start, raise and extend (pure; the agent wraps these) ---- */
  O.decisionDrafts = function (world, max) {
    var out = [], sg = O.suggestions(world);
    sg.filter(function (s0) { var cc = world.campaigns.byId[s0.campaignId]; return cc && cc.status === 'scheduled'; }).slice(0, max || 1).forEach(function (s) {   // agents never change drafts
      var c = world.campaigns.byId[s.campaignId], f = s.forecast, best = s.best, cur = f.curRow, key = best.key;
      var raise = cur && cur.key !== 'none', plan = O.applyActions(world, s.campaignId, key), acts = [], t = O.TIERS[key];
      if (!t) return;
      if (plan.create) { var cr = JSON.parse(JSON.stringify(plan.create)); cr.payload.tmpId = '$offer1'; acts.push(cr); }
      acts.push({ type: 'campaign/setOffer', payload: { id: s.campaignId, offerId: plan.offerId || '$offer1' } });
      var ex = best.extra;
      out.push({ kind: 'offer-decision', risk: 'medium', horizon: 0, target: { kind: 'campaign', id: s.campaignId },
        title: !raise ? 'Start ' + best.label.toLowerCase() + ' on ' + c.name
          : (t.type === 'percent' && O.TIERS[cur.key] && O.TIERS[cur.key].type === 'percent' && t.value > O.TIERS[cur.key].value ? 'Raise the discount on ' + c.name + ' to ' + best.label.toLowerCase() : 'Switch the offer on ' + c.name + ' to ' + best.label.toLowerCase()),
        rationale: best.label + ' is expected to add about ' + num(ex.mid) + ' ' + f.noun + ' (' + num(ex.lo) + ' to ' + num(ex.hi) + ') and about ' + money(best.net.mid, { compact: true }) + ' after the margin it gives away' + (cur && cur.net ? ', against ' + money(cur.net.mid, { compact: true }) + ' for ' + cur.label.toLowerCase() : '') + '. Margin after the offer: about ' + best.margin + '%.',
        evidence: [{ label: 'People it reaches', value: num(f.audience) }, { label: 'Margin after', value: best.margin + '%' }, { label: 'Based on', value: f.basis === 'model' ? 'how this store responds to offers' : 'your own past campaigns' }],
        impact: { metric: 'revenue', unit: '$', delta: Math.round(best.net.mid), lo: Math.round(best.net.lo), hi: Math.round(best.net.hi), horizonDays: Math.max(1, Math.round((c.endTick - c.startTick) / 24)), confidence: 0.6 },
        actions: acts, diff: [{ label: 'Offer on ' + c.name, before: cur ? cur.label : 'No offer', after: best.label }] });
    });
    // Extend: an active offer ending within two days that has paid for itself (a held-out range above zero) and has cap room.
    var now = world.meta.tick;
    O.list(world).forEach(function (o) {
      if (out.length >= (max || 1) + 1 || o.status !== 'active' || !isNum(o.endTick) || o.endTick < now || o.endTick > now + 48) return;
      var res = O.results(world, o.id), cap = O.capState(world, o.id);
      if (!res.ready || !(res.incrementalLo > 0) || cap.level === 'near' || cap.level === 'over') return;
      var live = res.campaigns.filter(function (x) { return x.status === 'live'; })[0];
      if (!live) return;
      out.push({ kind: 'offer-decision', risk: 'medium', horizon: 0, target: { kind: 'campaign', id: live.id },
        title: 'Extend ' + o.name + ' by a week',
        rationale: res.text + ' It ends ' + MC.time.dayLabel(Math.floor((o.endTick - 1) / 24), { style: 'short' }) + '. The low end of the range is above zero, so a week more is likely to keep paying for itself.',
        evidence: [{ label: 'Added so far', value: money(res.incremental, { compact: true }) }, { label: 'Range', value: money(res.incrementalLo, { compact: true }) + ' to ' + money(res.incrementalHi, { compact: true }) }],
        impact: null, actions: [{ type: 'offer/update', payload: { id: o.id, patch: { endTick: o.endTick + 7 * 24 } } }],
        diff: [{ label: 'Ends', before: MC.time.dayLabel(Math.floor((o.endTick - 1) / 24), { style: 'short' }), after: MC.time.dayLabel(Math.floor((o.endTick + 7 * 24 - 1) / 24), { style: 'short' }) }] });
    });
    return out;
  };
  // The Budget Pacer's draft when an active offer has used its discount budget.
  O.capDrafts = function (world) {
    var out = [];
    O.capsOver(world).forEach(function (x) {
      if (x.cap.level !== 'over') return;
      var live = O.campaignsOf(world, x.offer.id).filter(function (c) { return c.status === 'live' || c.status === 'paused'; })[0];
      if (!live) return;
      out.push({ kind: 'offer-cap', risk: 'low', horizon: 0, target: { kind: 'campaign', id: live.id }, title: 'Archive ' + x.offer.name + ': its discount budget is used up',
        rationale: x.offer.name + ' has given away about ' + money(x.cap.spent, { compact: true }) + ' against a ' + money(x.cap.cap, { compact: true }) + ' discount budget. Archiving it keeps new campaigns and codes from using it; campaigns already running keep it until they end.',
        evidence: [{ label: 'Given away', value: money(x.cap.spent, { compact: true }) }, { label: 'Budget', value: money(x.cap.cap, { compact: true }) }], impact: null,
        actions: [{ type: 'offer/update', payload: { id: x.offer.id, patch: { status: 'archived' } } }], diff: [{ label: 'Status', before: 'Active', after: 'Archived' }] });
    });
    return out;
  };

  /* ---- logged actions: imports and the stacking rule ---- */
  (function () {
    var C = MC.catalog, assign2 = Object.assign;
    if (!C || !C.define) return;
    function roleE(ctx, perm, what) { return C.can && ctx.user && !C.can(ctx.by, perm) ? 'Your role can’t ' + what + '.' : null; }
    C.define('offer/setPool', {
      by: ['user'], label: 'Import a code list', entity: function () { return undefined; },
      validate: function (world, p, ctx) {
        var e = roleE(ctx, 'approve', 'change offers'); if (e) return e;
        var o = p && O.get(world, p.id);
        if (!o) return 'That offer no longer exists.';
        if (p.codes === null) return O.pool(world, p.id) ? null : 'This offer has no imported list.';
        if (!Array.isArray(p.codes) || !p.codes.length) return 'The list has no codes.';
        if (p.codes.length > 5000) return 'Import up to 5,000 codes at a time.';
        var chk = O.parseCodes(world, p.id, p.codes.join('\n'));
        if (chk.bad.length) return 'Some codes can’t be used: ' + chk.bad[0].code + ' (' + chk.bad[0].why + ')' + (chk.bad.length > 1 ? ' and ' + (chk.bad.length - 1) + ' more' : '') + '.';
        return null;
      },
      reduce: function (world, p, ctx) {
        var S = world.offers || {}, pools = assign2({}, S.pools);
        if (p.codes === null) delete pools[p.id]; else pools[p.id] = { codes: p.codes.map(function (c) { return String(c).toUpperCase(); }), tick: ctx.tick, by: ctx.by || 'user' };
        world.offers = assign2({}, S, { pools: pools });
      },
      inverse: function (world, p) { var pl = O.pool(world, p.id); return [{ type: 'offer/setPool', payload: { id: p.id, codes: pl ? pl.codes.slice() : null } }]; },
      describe: function (world, p) { var o = O.get(world, p.id); return p.codes === null ? 'You removed the imported codes from “' + (o ? o.name : p.id) + '”' : 'You imported ' + p.codes.length + ' codes for “' + (o ? o.name : p.id) + '”'; }
    });
    C.define('offer/setStacking', {
      by: ['user'], label: 'Offer stacking rule', entity: function () { return undefined; },
      validate: function (world, p, ctx) { var e = roleE(ctx, 'settings', 'change the stacking rule'); if (e) return e; return p && (p.mode === 'best' || p.mode === 'allow') ? null : 'Pick “the larger wins” or “offers marked can combine apply together”.'; },
      reduce: function (world, p) { world.offers = assign2({}, world.offers || {}, { stacking: p.mode }); },
      inverse: function (world) { return [{ type: 'offer/setStacking', payload: { mode: O.stacking(world) } }]; },
      describe: function (world, p) { return 'You set the offer stacking rule: ' + O.STACK_WORDS[p.mode].toLowerCase(); }
    });
    if (C.UNDO_TABLE) { C.UNDO_TABLE['offer/setPool'] = ['setting', 'restores the previous code list']; C.UNDO_TABLE['offer/setStacking'] = ['setting', 'restores the previous stacking rule']; }
  })();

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
