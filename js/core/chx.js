/* Marketing Cloud - MC.chx: channels and lifecycle depth (Phase 8 wave 2, lane P8F; docs/research/channels-lifecycle-refresh.md).
   One place for what the first five channels never had:
     - the channel catalogue (MC.chx.CHANNELS / MC.CH.CATALOG): 11 channels, each with a consent type, a cap scope, a preview, limits and a checklist
       (CHN-1, CHN-2). MC.CH.ALL stays the five channels the profile arrays and the simulator are built on; MC.CH.EVERY lists all eleven.
     - objects for the new channels in world.chx: in-app messages and content cards, web push, MMS sends, organic social posts (with a publishing
       state) and paid structures (objective, ad groups or ad sets, budgets, learning state, audience sync with match rate) (CHN-5, CHN-6, CHN-9, PAD-1..3).
       In the sample they are simulated by chx/tick (a logged sim action, once a day); in a real workspace nothing is simulated and each says "not connected".
     - regional quiet hours (per state rules, opt-in) read by the send path, and the engagement label and best-channel choice the journey steps use.
     - per-campaign send kind, and the paid learning guardrail.
   Pure functions of the world they are given (never the store); no clock, no randomness (hashes of ids). State changes are catalog actions (chx/*). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var C = MC.catalog;
  if (!C || typeof C.define !== 'function') return;
  var X = MC.chx = MC.chx || {};
  var assign = Object.assign, H = C._h;

  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function isInt(x) { return isNum(x) && Math.floor(x) === x; }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function str(x) { return typeof x === 'string' ? x : ''; }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
  function fnv(s) { return MC.util.fnv1a(String(s)); }
  function plural(n, a, b) { return Math.round(n) + ' ' + (n === 1 ? a : (b || a + 's')); }
  function isReal(w) { return !!(w && w.meta && w.meta.real); }
  function camp(w, id) { return w.campaigns && w.campaigns.byId[id] || null; }
  function roleErr(ctx, perm, what) { return C.can && ctx.user && !C.can(ctx.by, perm) ? 'Your role can’t ' + what + '.' : null; }
  function tickOf(w) { return w && w.meta ? w.meta.tick : 0; }

  /* ======================= the channel catalogue (CHN-1, CHN-2) ======================= */
  // base: the channel the simulator and the profile arrays know it as. consent: which opt-in it needs (never inferred from another).
  X.CHANNELS = [
    { id: 'email', label: 'Email', platform: 'Email', group: 'owned', consent: 'email', consentWord: 'email marketing', cap: 'email', preview: 'email', base: 'email', sim: 'engine',
      limits: 'One-click unsubscribe, an authenticated sender and a plain-text part.', checklist: ['Sender authenticated', 'Unsubscribe link in the footer', 'Plain-text part'] },
    { id: 'sms', label: 'SMS', platform: 'SMS', group: 'owned', consent: 'sms', consentWord: 'text-message marketing', cap: 'sms', preview: 'sms', base: 'sms', sim: 'engine',
      limits: '160 characters in one part (GSM-7), 70 with an emoji (UCS-2). STOP and HELP replies. Never sent in quiet hours.', checklist: ['Text-message consent audience', 'Quiet hours by recipient', 'Opt-out wording'] },
    { id: 'mms', label: 'MMS', platform: 'MMS', group: 'owned', consent: 'sms', consentWord: 'text-message marketing', cap: 'sms', preview: 'sms', base: 'sms', sim: 'chx',
      limits: 'A picture or short video with the text. Billed as at least three text parts.', checklist: ['Text-message consent audience', 'Media under the carrier limit', 'Opt-out wording'], needs: 'a text-message provider that sends MMS' },
    { id: 'push', label: 'Push', platform: 'Mobile push', group: 'owned', consent: 'push', consentWord: 'push', cap: 'push', preview: 'push', base: 'push', sim: 'engine',
      limits: 'Title, body and a deep link in a 4 KB payload.', checklist: ['Push permission', 'Deep link', 'Quiet hours by recipient'] },
    { id: 'webpush', label: 'Web push', platform: 'Browser push', group: 'owned', consent: 'push', consentWord: 'web push', cap: 'push', preview: 'push', base: 'push', sim: 'chx',
      limits: 'Works in Chrome, Edge and Firefox. Safari needs a recent version, and on iPhone the site must be added to the Home Screen first.', checklist: ['Soft prompt before the browser prompt', 'Site served over https'], needs: 'the Fernway web push script on the site' },
    { id: 'inapp', label: 'In-app', platform: 'In-app message', group: 'owned', consent: 'push', consentWord: 'in-app', cap: 'inapp', preview: 'inapp', base: 'push', sim: 'chx',
      limits: 'Slide-up, modal or full screen, shown by an app event. The highest priority wins; one at a time.', checklist: ['Trigger event', 'Priority and cooldown'], needs: 'the app SDK reporting events' },
    { id: 'inbox', label: 'Content card', platform: 'Content card (inbox)', group: 'owned', consent: 'push', consentWord: 'in-app', cap: 'none', preview: 'inapp', base: 'push', sim: 'chx',
      limits: 'A card that stays in the feed until it expires or is dismissed. Not for time-critical messages.', checklist: ['Expiry date', 'Dismissal'], needs: 'the app SDK reporting events' },
    { id: 'organic', label: 'Social post', platform: 'Organic social', group: 'organic', consent: 'none', consentWord: 'none needed', cap: 'none', preview: 'social', base: 'social', sim: 'chx',
      limits: 'Per-network text and picture limits; a post is scheduled, then published.', checklist: ['Network text limit', 'Picture ratio', 'Approval before it is scheduled'], needs: 'a connected social account' },
    { id: 'social', label: 'Paid social', platform: 'Meta feed and stories', group: 'paid', consent: 'ads', consentWord: 'ad matching', cap: 'paid', preview: 'display-ad', base: 'social', sim: 'engine',
      limits: 'Objective, ad sets (audience, placements, budget) and ads (creative). New or heavily edited ad sets go through a learning phase.', checklist: ['Objective', 'Budget mode', 'Creative sizes per placement'], needs: 'a connected ad account' },
    { id: 'search', label: 'Paid search', platform: 'Google Search', group: 'paid', consent: 'none', consentWord: 'none needed', cap: 'paid', preview: 'search-ad', base: 'web', sim: 'chx',
      limits: 'Responsive search ads: up to 15 headlines of 30 characters and 4 descriptions of 90. Keywords, match types and negatives.', checklist: ['Objective', 'Budget mode', 'Keywords and negatives', 'Headlines and descriptions'], needs: 'a connected ad account' },
    { id: 'web', label: 'Display and video', platform: 'Google Display', group: 'paid', consent: 'ads', consentWord: 'ad matching', cap: 'paid', preview: 'display-ad', base: 'web', sim: 'engine',
      limits: 'Asset groups, audience signals and placements.', checklist: ['Objective', 'Budget mode', 'Creative sizes per placement'], needs: 'a connected ad account' }
  ];
  var BYID = {};
  X.CHANNELS.forEach(function (c) { BYID[c.id] = c; });
  X.channel = function (id) { return BYID[id] || null; };
  X.ids = function () { return X.CHANNELS.map(function (c) { return c.id; }); };
  X.CONSENT_TYPES = { email: 'Email marketing', sms: 'Text-message marketing', push: 'Push and in-app', ads: 'Ad matching', none: 'None needed' };
  X.platformLabel = function (id) { return BYID[id] ? BYID[id].platform : (MC.CH && MC.CH.LABEL && MC.CH.LABEL[id]) || id; };
  MC.CH = MC.CH || {};
  MC.CH.CATALOG = BYID;
  MC.CH.EVERY = X.ids();
  MC.CH.PLATFORM = {}; X.CHANNELS.forEach(function (c) { MC.CH.PLATFORM[c.id] = c.platform; });

  // status(world, id) -> { state: 'ready' | 'sample' | 'not-connected', text }: honest about what runs here.
  X.status = function (world, id) {
    var c = BYID[id];
    if (!c) return { state: 'not-connected', text: 'Unknown channel.' };
    if (c.sim === 'engine') return { state: 'ready', text: isReal(world) ? (c.group === 'paid' ? 'Spend and results come from the connected ad account.' : 'Sends through your connected provider.') : 'Simulated in the sample workspace.' };
    if (isReal(world)) return { state: 'not-connected', text: 'Not connected. This needs ' + (c.needs || 'a connection') + '; nothing is sent or shown until it is. Connect it under Data, Sources.' };
    return { state: 'sample', text: 'Simulated in the sample workspace. A real workspace needs ' + (c.needs || 'a connection') + '.' };
  };
  X.checklist = function (id) { var c = BYID[id]; return c ? c.checklist.slice() : []; };

  /* ======================= state ======================= */
  var EMPTY = { seq: 0, objs: { byId: {}, order: [] }, quiet: { regional: false, emailFollowsSms: false }, syncs: {}, hooks: {}, log: [] };
  function slice(w) { return (w && w.chx) || EMPTY; }
  function put(w, patch) { w.chx = assign({}, slice(w), patch); }
  X.state = slice;
  function putObj(w, o) {
    var s = slice(w), byId = assign({}, s.objs.byId), order = s.objs.order.slice();
    if (!byId[o.id]) order.push(o.id);
    byId[o.id] = o;
    put(w, { objs: { byId: byId, order: order } });
  }
  function delObj(w, id) {
    var s = slice(w), byId = assign({}, s.objs.byId);
    delete byId[id];
    put(w, { objs: { byId: byId, order: s.objs.order.filter(function (x) { return x !== id; }) } });
  }
  X.get = function (w, id) { return slice(w).objs.byId[id] || null; };
  X.list = function (w, kind, campaignId) {
    var s = slice(w);
    return s.objs.order.map(function (id) { return s.objs.byId[id]; }).filter(function (o) { return o && (!kind || o.kind === kind) && (!campaignId || o.campaignId === campaignId); });
  };

  /* ======================= reach and consent per channel (AUD-7, CHN-2) ======================= */
  var BIT = { email: 1, sms: 2, push: 4, ads: 8 };
  // consentOf(world, i, channelId) -> { ok, reason } ; SMS consent is never inferred from email consent.
  X.consentOf = function (world, i, ch) {
    var c = BYID[ch], P = world.profiles;
    if (!c || c.consent === 'none') return { ok: true, reason: '' };
    var b = BIT[c.consent];
    if (!(P.consent[i] & b)) return { ok: false, reason: 'no ' + (c.consent === 'sms' ? 'SMS' : c.consentWord) + ' consent' };
    if (P.unsub[i] & b && b !== 8) return { ok: false, reason: 'unsubscribed from ' + c.consentWord };
    return { ok: true, reason: '' };
  };
  // reach(world, segmentId|null) -> { total, rows: [{ ch, label, n, pct, reason }] }  the people in an audience each channel can reach
  X.reach = function (world, segId) {
    var P = world.profiles, n = P.n, bits = segId && MC.segments && MC.segments.members ? MC.segments.members(world, segId) : null, total = 0, i;
    var cnt = {}, none = {};
    X.CHANNELS.forEach(function (c) { cnt[c.id] = 0; none[c.id] = 0; });
    for (i = 0; i < n; i++) {
      if (bits && !bits[i]) continue;
      total++;
      X.CHANNELS.forEach(function (c) {
        if (c.consent === 'none') { cnt[c.id]++; return; }
        var b = BIT[c.consent];
        if ((P.consent[i] & b) && (b === 8 || !(P.unsub[i] & b))) cnt[c.id]++; else none[c.id]++;
      });
    }
    return { total: total, rows: X.CHANNELS.filter(function (c) { return c.group !== 'organic' && c.id !== 'search'; }).map(function (c) {
      var m = cnt[c.id], ms = c.group === 'paid' ? X.matchRate(segId || 'all', ['email']) : 1;
      var shown = c.group === 'paid' ? Math.round(m * ms) : m;
      return { ch: c.id, label: c.label, n: shown, pct: total ? shown / total : 0, reason: c.consent === 'none' ? '' : (total - m) + ' without ' + c.consentWord + ' consent' + (c.group === 'paid' ? '; about ' + Math.round((1 - ms) * 100) + '% of the rest cannot be matched by the platform' : '') };
    }) };
  };

  /* ======================= engagement label and best channel (AUD-6, JRN-4, JRN-5) ======================= */
  // From what the person did (the per-channel send/open/click counters), never random: score = opens + 2 clicks over sends.
  X.engagement = function (P, i) {
    var sent = 0, opens = 0, clicks = 0, eb = i * 9, c;
    for (c = 0; c < 3; c++) { sent += P.eng[eb + c * 3] || 0; opens += P.eng[eb + c * 3 + 1] || 0; clicks += P.eng[eb + c * 3 + 2] || 0; }
    var label;
    if (sent < 2) label = opens + clicks > 0 ? 'medium' : 'low';
    else if (opens + clicks === 0) label = sent >= 4 ? 'lapsed' : 'low';
    else { var r = (opens + 2 * clicks) / sent; label = r >= 0.9 ? 'high' : (r >= 0.35 ? 'medium' : 'low'); }
    return { label: label, sent: sent, opens: opens, clicks: clicks };
  };
  X.engagementCounts = function (world, bits) {
    var P = world.profiles, out = { high: 0, medium: 0, low: 0, lapsed: 0 }, i;
    for (i = 0; i < P.n; i++) if (!bits || bits[i]) out[X.engagement(P, i).label]++;
    return out;
  };
  var OWNED3 = ['email', 'sms', 'push'];
  // bestChannel(world, i, step, campaign) -> { channel|null, reason, skipped: [{ ch, why }] }. The rule is stated, never a hidden model:
  // try the channel they engage with most (when the step says "recent"), then the step's order; skip any without consent or not on the campaign.
  X.bestChannel = function (world, i, step, c) {
    var P = world.profiles, order = arr(step && step.order).slice(), skipped = [], pick = null, why = '';
    if (step && step.rule === 'recent') {
      var best = -1, bi = -1, eb = i * 9, k;
      for (k = 0; k < 3; k++) { var v = (P.eng[eb + k * 3 + 1] || 0) + 2 * (P.eng[eb + k * 3 + 2] || 0); if (v > best && order.indexOf(OWNED3[k]) >= 0) { best = v; bi = k; } }
      if (bi >= 0 && best > 0) { order = [OWNED3[bi]].concat(order.filter(function (x) { return x !== OWNED3[bi]; })); why = 'they engage with ' + OWNED3[bi] + ' most'; }
    }
    for (var q = 0; q < order.length; q++) {
      var ch = order[q], cc = BYID[ch];
      if (c && c.channels && ch !== 'inapp' && c.channels.indexOf(ch) < 0) { skipped.push({ ch: ch, why: 'not on this campaign' }); continue; }
      var cs = X.consentOf(world, i, ch);
      if (!cs.ok) { skipped.push({ ch: ch, why: cs.reason }); continue; }
      pick = ch; if (!why) why = 'first in the order with consent'; void cc; break;
    }
    var reason = pick ? (skipped.length ? 'Moved to ' + (BYID[pick] ? BYID[pick].label : pick) + ' (' + skipped.map(function (s) { return (BYID[s.ch] ? BYID[s.ch].label : s.ch) + ': ' + s.why; }).join('; ') + ')' : 'Chosen: ' + (BYID[pick] ? BYID[pick].label : pick) + ' (' + why + ')') : 'No channel to use: ' + (skipped.map(function (s) { return (BYID[s.ch] ? BYID[s.ch].label : s.ch) + ': ' + s.why; }).join('; ') || 'none listed');
    return { channel: pick, reason: reason, skipped: skipped, moved: !!(pick && skipped.length) };
  };

  /* ======================= regional quiet hours (CHN-3) ======================= */
  // Floors and stricter rules. Only the federal window is confirmed from a primary source; state rules are third-party summaries and say so.
  X.QUIET_RULES = [
    { id: 'us', label: 'US federal floor', states: null, start: 21, end: 8, confirmed: true, note: 'No texts before 8 am or after 9 pm in the recipient’s local time.' },
    { id: 'tx', label: 'Texas', states: ['TX'], start: 21, end: 9, confirmed: false, note: 'A stricter state window reported by an SMS vendor. Check with counsel before relying on it.' },
    { id: 'fl', label: 'Florida', states: ['FL'], start: 20, end: 8, confirmed: false, note: 'A stricter state window reported by an SMS vendor. Check with counsel before relying on it.' },
    { id: 'ok', label: 'Oklahoma', states: ['OK'], start: 20, end: 8, confirmed: false, note: 'A stricter state window reported by an SMS vendor. Check with counsel before relying on it.' }
  ];
  X.quietSettings = function (w) { return assign({ regional: false, emailFollowsSms: false }, slice(w).quiet); };
  // The window that applies to a state: the later start and the earlier... the longer of the base window and the state rule.
  X.windowFor = function (base, rule) {
    if (!rule) return base;
    return assign({}, base, { start: Math.min(base.start, rule.start), end: Math.max(base.end, rule.end) });
  };
  // regionalQuiet(world) -> null when off, else { rule: Uint8Array (0 none, k = rule k), windows: [null, {start,end,channels}...], emailToo }
  X.regionalQuiet = function (w) {
    var q = X.quietSettings(w);
    if (!q.regional) return null;
    var P = w.profiles, n = P.n, base = (w.guardrails && w.guardrails.quiet) || { start: 21, end: 8, channels: ['sms', 'push'] };
    var key = n + '|' + base.start + '|' + base.end;
    var cache = w._rq;
    if (cache && cache.key === key && cache.P === P) return cache.val;
    var states = (MC.data && MC.data.STATES) || [], rules = X.QUIET_RULES.filter(function (r) { return r.states; }), rule = new Uint8Array(n), windows = [null];
    rules.forEach(function (r) { windows.push(X.windowFor(base, r)); });
    var idxOf = states.map(function (s) {
      var id = typeof s === 'string' ? s : (s && (s.id || s.code)), k = -1;
      rules.forEach(function (r, j) { if (r.states.indexOf(id) >= 0) k = j + 1; });
      return k < 0 ? 0 : k;
    });
    for (var i = 0; i < n; i++) rule[i] = P.state && P.state[i] < idxOf.length ? idxOf[P.state[i]] : 0;
    var val = { rule: rule, windows: windows };
    w._rq = { key: key, P: P, val: val };
    return val;
  };
  // The ordered reasons a send can be held, in the order the send path checks them (Klaviyo order: quiet hours, then caps).
  X.SEND_ORDER = ['consent', 'quiet hours', 'frequency caps', 'send window', 'budget'];
  X.quietSentence = function (w) {
    var q = X.quietSettings(w), base = (w.guardrails && w.guardrails.quiet) || { start: 21, end: 8 };
    function hh(h) { return (h % 12 === 0 ? 12 : h % 12) + (h < 12 ? ' am' : ' pm'); }
    return (q.regional ? 'Quiet hours follow the strictest rule where the person lives: ' + X.QUIET_RULES.filter(function (r) { return r.states; }).map(function (r) { return r.label + ' ' + hh(Math.min(base.start, r.start)) + ' to ' + hh(Math.max(base.end, r.end)); }).join(', ') + '; everywhere else ' + hh(base.start) + ' to ' + hh(base.end) + '.'
      : 'Quiet hours are ' + hh(base.start) + ' to ' + hh(base.end) + ' in each person’s own time zone for text and push. Turn on state rules to follow stricter states.') + (q.emailFollowsSms ? ' Email steps that follow a text step keep the same hours.' : '');
  };
  C.define('chx/setQuiet', {
    by: ['user', 'agent:lifecycle'], label: 'Change quiet hours',
    entity: function () { return { kind: 'guardrail', id: 'quiet' }; },
    validate: function (w, p, ctx) {
      var e = roleErr(ctx, 'schedule', 'change quiet hours'); if (e) return e;
      if (!isObj(p)) return 'Say what to change.';
      if (p.regional !== undefined && typeof p.regional !== 'boolean') return 'State rules are on or off.';
      if (p.emailFollowsSms !== undefined && typeof p.emailFollowsSms !== 'boolean') return 'That is on or off.';
      return null;
    },
    reduce: function (w, p) { var q = assign({}, X.quietSettings(w)); if (p.regional !== undefined) q.regional = p.regional; if (p.emailFollowsSms !== undefined) q.emailFollowsSms = p.emailFollowsSms; put(w, { quiet: q }); w._rq = null; },
    inverse: function (w) { var q = X.quietSettings(w); return [{ type: 'chx/setQuiet', payload: { regional: q.regional, emailFollowsSms: q.emailFollowsSms } }]; },
    describe: function (w, p) { return 'You ' + (p.regional === true ? 'turned on state quiet-hours rules' : p.regional === false ? 'turned off state quiet-hours rules' : 'changed quiet hours') + (p.emailFollowsSms === true ? ' and made email follow text hours' : ''); }
  });

  /* ======================= objects for the new channels ======================= */
  X.KINDS = { inapp: 'In-app message', webpush: 'Web push', mms: 'MMS', post: 'Social post', paid: 'Paid campaign' };
  X.INAPP_FORMATS = { slideup: 'Slide-up', modal: 'Modal', full: 'Full screen', card: 'Content card' };
  X.TRIGGERS = { session_start: 'Opens the app', push_click: 'Taps a push', purchase: 'Places an order', cart_add: 'Adds to cart' };
  X.NETWORKS = { instagram: 'Instagram', linkedin: 'LinkedIn', x: 'X', facebook: 'Facebook' };
  X.OBJECTIVES = { sales: 'Sales', leads: 'Leads', traffic: 'Traffic', awareness: 'Awareness' };
  X.LEARN = { needed: 50, windowDays: 7, editPct: 20, note: 'About 50 results in 7 days, as reported by the platform. Check the platform’s own guidance; it changes.' };
  X.MIN_AUDIENCE = { google: 1000, meta: 100 };   // Google states about 1,000; Meta's minimum is not confirmed here, so it is a warning
  X.PLATFORMS = { google: 'Google', meta: 'Meta' };

  function nextId(w, kind) { var n = slice(w).seq + 1; return kind + '-' + n; }
  function audOk(w, id) { return !id || !!(w.segments && w.segments.byId[id]); }
  // objErr(world, obj, prev) -> plain sentence or null
  X.objErr = function (w, o, prev) {
    if (!isObj(o) || !X.KINDS[o.kind]) return 'Pick what to make.';
    if (o.campaignId && !camp(w, o.campaignId)) return 'That campaign no longer exists.';
    if (!audOk(w, o.audienceId)) return 'Pick an audience that exists.';
    if (o.kind === 'inapp') {
      if (!X.INAPP_FORMATS[o.format]) return 'Pick slide-up, modal, full screen or card.';
      if (o.format !== 'card' && !X.TRIGGERS[o.trigger]) return 'Pick the event that shows it.';
      if (!(isInt(o.priority) && o.priority >= 1 && o.priority <= 9)) return 'Priority is 1 (first) to 9.';
      if (!(isInt(o.cooldownSec) && o.cooldownSec >= 0 && o.cooldownSec <= 86400)) return 'The cooldown is 0 seconds to 24 hours.';
      if (!str(o.title).trim() || str(o.title).length > 60) return 'Give it a title of up to 60 characters.';
      if (str(o.body).length > 240) return 'The body is limited to 240 characters.';
      if (o.format === 'card' && !isNum(o.expiryDay)) return 'A card needs an expiry date, so it does not stay in the feed forever.';
    } else if (o.kind === 'webpush') {
      if (!str(o.title).trim() || str(o.title).length > 50) return 'Give it a title of up to 50 characters.';
      if (str(o.body).length > 120) return 'The body is limited to 120 characters.';
      if (!/^https:\/\//.test(str(o.link))) return 'The link must be a secure (https) address.';
    } else if (o.kind === 'mms') {
      if (!str(o.text).trim()) return 'Write the text.';
      if (!o.media) return 'An MMS needs a picture or video; send an SMS without one.';
      if (!/(stop|opt)/i.test(str(o.text) + ' ' + str(o.optOut))) return 'Add the opt-out words (for example “Reply STOP to opt out”).';
    } else if (o.kind === 'post') {
      if (!X.NETWORKS[o.network]) return 'Pick a network.';
      var info = MC.channels && MC.channels.socialInfo ? MC.channels.socialInfo({ network: o.network, text: o.text }) : null;
      if (!str(o.text).trim()) return 'Write the post.';
      if (info && info.over) return X.NETWORKS[o.network] + ' allows ' + info.max + ' characters and this is ' + info.chars + '. Cut ' + (info.chars - info.max) + '.';
      if (['draft', 'scheduled', 'published', 'failed'].indexOf(o.status) < 0) return 'Unknown post state.';
      if (o.status === 'scheduled' && !isNum(o.scheduledTick)) return 'Pick when it goes out.';
    } else if (o.kind === 'paid') {
      if (['meta', 'google'].indexOf(o.platform) < 0) return 'Pick Meta or Google.';
      if (['social', 'search', 'display'].indexOf(o.format) < 0) return 'Pick paid social, search or display.';
      if (!X.OBJECTIVES[o.objective]) return 'Pick an objective: sales, leads, traffic or awareness.';
      if (['daily', 'lifetime'].indexOf(o.budgetMode) < 0) return 'Pick a daily or a lifetime budget.';
      if (!(isNum(o.budget) && o.budget > 0 && o.budget <= 1e7)) return 'Set a budget above $0.';
      if (!str(o.name).trim()) return 'Give it a name.';
      if (['draft', 'active', 'paused'].indexOf(o.state) < 0) return 'Unknown state.';
      if (!Array.isArray(o.groups) || !o.groups.length || o.groups.length > 12) return 'A paid campaign needs 1 to 12 ' + (o.format === 'search' ? 'ad groups' : 'ad sets') + '.';
      for (var q = 0; q < o.groups.length; q++) {
        var g = o.groups[q];
        if (!isObj(g) || !str(g.id) || !str(g.name).trim()) return 'Every ' + (o.format === 'search' ? 'ad group' : 'ad set') + ' needs a name.';
        if (!(isNum(g.budget) && g.budget > 0)) return 'Every ' + (o.format === 'search' ? 'ad group' : 'ad set') + ' needs a budget.';
        if (!audOk(w, g.audienceId)) return 'Pick an audience that exists.';
      }
    }
    void prev;
    return null;
  };

  // The checklist a channel adds, each pass or fail (PAD-1: objective, budget mode and creative specs for a paid channel).
  var SPEC = { social: ['4:5', '9:16'], display: ['1.91:1', '1:1'] };
  X.readiness = function (w, o) {
    if (!o) return [];
    var out = [];
    function add(id, label, pass, detail) { out.push({ id: id, label: label, pass: !!pass, detail: detail || '' }); }
    if (o.kind === 'paid') {
      add('objective', 'Objective', !!X.OBJECTIVES[o.objective], X.OBJECTIVES[o.objective] ? X.OBJECTIVES[o.objective] : 'Pick one');
      add('budgetMode', 'Budget mode', ['daily', 'lifetime'].indexOf(o.budgetMode) >= 0, o.budgetMode === 'daily' ? 'Daily average of ' + MC.fmt.money(o.budget) + '. The platform may spend up to twice that on one day.' : (o.budgetMode === 'lifetime' ? MC.fmt.money(o.budget) + ' over the whole run' : 'Pick one'));
      o.groups.forEach(function (g) { add('aud-' + g.id, (o.format === 'search' ? 'Ad group' : 'Ad set') + ' “' + g.name + '” has an audience', !!g.audienceId || o.format === 'search', g.audienceId ? '' : (o.format === 'search' ? 'Search reaches people by keyword' : 'Pick an audience')); });
      if (o.format === 'search') {
        var kw = o.groups.reduce(function (a, g) { return a + arr(g.keywords).length; }, 0);
        add('keywords', 'Keywords', kw > 0, kw ? plural(kw, 'keyword') + (arr(o.negatives).length ? ' and ' + plural(arr(o.negatives).length, 'negative') : '') : 'Add at least one keyword');
        add('ads', 'Headlines and descriptions', arr(o.headlines).length >= 3 && arr(o.descriptions).length >= 2, arr(o.headlines).length + ' headlines, ' + arr(o.descriptions).length + ' descriptions (needs 3 and 2)');
      } else {
        var need = SPEC[o.format] || [], have = arr(o.ratios), miss = need.filter(function (r) { return have.indexOf(r) < 0; });
        add('creative', 'Creative sizes', !miss.length, miss.length ? 'Missing ' + miss.join(' and ') + ': cannot serve ' + (miss.indexOf('9:16') >= 0 ? 'stories and reels' : 'the feed') : 'Every placement is covered');
      }
    } else if (o.kind === 'post') {
      var info = MC.channels && MC.channels.socialInfo ? MC.channels.socialInfo({ network: o.network, text: o.text }) : null;
      add('limit', 'Fits the network’s text limit', !info || !info.over, info ? info.chars + ' of ' + info.max + ' characters' : '');
      add('approval', 'Approved before it is scheduled', !!o.approved || o.status === 'draft', o.approved ? 'Approved' : 'Needs an approval');
    } else if (o.kind === 'inapp') {
      add('trigger', 'Trigger event', o.format === 'card' || !!X.TRIGGERS[o.trigger], o.format === 'card' ? 'Cards sit in the feed' : (X.TRIGGERS[o.trigger] || 'Pick one'));
      add('priority', 'Priority and cooldown', true, 'Priority ' + o.priority + ', cooldown ' + o.cooldownSec + ' s');
    } else if (o.kind === 'mms') {
      add('media', 'Has a picture or video', !!o.media, '');
      add('optout', 'Opt-out wording', /(stop|opt)/i.test(str(o.text) + ' ' + str(o.optOut)), '');
    } else if (o.kind === 'webpush') {
      add('https', 'Link is secure', /^https:\/\//.test(str(o.link)), '');
    }
    return out;
  };

  X.STATE_WORD = { draft: 'Draft', scheduled: 'Scheduled', published: 'Published', failed: 'Failed', live: 'Live', paused: 'Paused', active: 'Running', sent: 'Sent', learning: 'Learning', limited: 'Limited', learned: 'Learned' };

  C.define('chx/put', {
    by: ['user', 'agent:designer', 'agent:planner', 'agent:pacer', 'agent:lifecycle', 'agent:copy', 'agent:audience'], label: 'Save channel item',
    entity: function (p) { return p && p.obj && p.obj.campaignId ? { kind: 'campaign', id: p.obj.campaignId } : undefined; },
    validate: function (w, p, ctx) {
      var e = roleErr(ctx, 'schedule', 'change channels'); if (e) return e;
      if (!isObj(p) || !isObj(p.obj)) return 'Describe the item.';
      var o = p.obj, prev = o.id ? X.get(w, o.id) : null;
      if (o.id && !prev) return 'That item no longer exists.';
      if (prev && prev.kind !== o.kind) return 'An item can’t change what it is.';
      if (prev && o.kind === 'paid') {   // PAD-2: a big edit to a learning ad set needs a reason
        for (var q = 0; q < o.groups.length; q++) {
          var g = o.groups[q], pg = prev.groups.filter(function (x) { return x.id === g.id; })[0];
          if (pg && pg.learning && pg.learning.state === 'learning' && pg.budget > 0 && Math.abs(g.budget - pg.budget) / pg.budget * 100 > X.LEARN.editPct && !str(p.reason).trim())
            return '“' + g.name + '” is still learning. A budget change over ' + X.LEARN.editPct + '% restarts the learning phase; say why you are changing it.';
        }
      }
      if (prev && o.kind === 'post' && prev.status === 'published') return 'A published post can’t be edited here.';
      if (o.kind === 'post' && o.status === 'scheduled' && !o.approved && ctx.agent) return 'A post needs an approval before an agent can schedule it.';
      return X.objErr(w, o, prev);
    },
    reduce: function (w, p, ctx) {
      var o = clone(p.obj), prev = o.id ? X.get(w, o.id) : null, s = slice(w);
      if (!prev) { o.id = nextId(w, o.kind); put(w, { seq: s.seq + 1 }); o.createdTick = ctx.tick; o.stats = o.stats || null; ctx.created.push(o.id); }
      else {
        o.createdTick = prev.createdTick; o.stats = prev.stats;
        if (o.kind === 'paid') o.groups.forEach(function (g) {
          var pg = prev.groups.filter(function (x) { return x.id === g.id; })[0];
          g.learning = pg ? clone(pg.learning) : { events: 0, needed: X.LEARN.needed, state: 'learning', resetTick: ctx.tick };
          if (pg && pg.budget > 0 && Math.abs(g.budget - pg.budget) / pg.budget * 100 > X.LEARN.editPct) g.learning = { events: 0, needed: X.LEARN.needed, state: 'learning', resetTick: ctx.tick, why: str(p.reason).trim() };
        });
        if (o.daily === undefined) o.daily = prev.daily;
      }
      if (o.kind === 'paid') { o.groups.forEach(function (g) { if (!g.learning) g.learning = { events: 0, needed: X.LEARN.needed, state: 'learning', resetTick: ctx.tick }; }); if (!o.daily) o.daily = []; }
      o.by = ctx.user ? (ctx.by || 'user') : ctx.origin; o.tick = ctx.tick;
      putObj(w, o);
      if (!prev && p.obj.campaignId) {
        var c = camp(w, p.obj.campaignId);
        if (c) H.putIn(w, 'campaigns', H.stamp(c, ctx, {}));
      }
    },
    inverse: function (w, p) {
      var prev = p.obj.id ? X.get(w, p.obj.id) : null;
      return prev ? [{ type: 'chx/restore', payload: { obj: clone(prev) } }] : [{ type: 'chx/remove', payload: { id: '$created:0' } }];
    },
    describe: function (w, p) { var o = p.obj; return 'You ' + (o.id ? 'changed' : 'made') + ' ' + (X.KINDS[o.kind] || 'a channel item').toLowerCase() + ' “' + str(o.title || o.name || o.text).slice(0, 40) + '”' + (p.reason ? ' (' + p.reason + ')' : ''); }
  });
  C.define('chx/restore', {
    by: ['user'], label: 'Restore channel item',
    validate: function (w, p) { return isObj(p) && isObj(p.obj) && X.KINDS[p.obj.kind] ? null : 'Nothing to restore.'; },
    reduce: function (w, p) { putObj(w, clone(p.obj)); },
    inverse: function (w, p) { var prev = X.get(w, p.obj.id); return prev ? [{ type: 'chx/restore', payload: { obj: clone(prev) } }] : [{ type: 'chx/remove', payload: { id: p.obj.id } }]; },
    describe: function (w, p) { return 'Restored ' + (X.KINDS[p.obj.kind] || 'an item').toLowerCase(); }
  });
  C.define('chx/remove', {
    by: ['user'], label: 'Remove channel item',
    validate: function (w, p, ctx) { var e = roleErr(ctx, 'schedule', 'change channels'); if (e) return e; var o = X.get(w, p && p.id); if (!o) return 'That item no longer exists.'; if (o.kind === 'post' && o.status === 'published') return 'A published post can’t be removed here.'; return null; },
    reduce: function (w, p) { delObj(w, p.id); },
    inverse: function (w, p) { var o = X.get(w, p.id); return o ? [{ type: 'chx/restore', payload: { obj: clone(o) } }] : []; },
    describe: function (w, p) { var o = X.get(w, p.id); return 'You removed ' + (o ? (X.KINDS[o.kind] || 'an item').toLowerCase() + ' “' + str(o.title || o.name || o.text).slice(0, 40) + '”' : 'an item'); }
  });
  // A state change on one item: schedule, approve, pause, run, retry.
  C.define('chx/setState', {
    by: ['user', 'agent:pacer', 'agent:planner'], label: 'Change channel item state',
    validate: function (w, p, ctx) {
      var e = roleErr(ctx, 'schedule', 'change channels'); if (e) return e;
      var o = X.get(w, p && p.id); if (!o) return 'That item no longer exists.';
      if (o.kind === 'post') {
        if (['draft', 'scheduled'].indexOf(p.state) < 0) return 'A post is a draft or scheduled.';
        if (p.state === 'scheduled' && !(o.approved || p.approve)) return 'Approve the post before it is scheduled.';
        if (p.state === 'scheduled' && !isNum(p.scheduledTick || o.scheduledTick)) return 'Pick when it goes out.';
        if (o.status === 'published') return 'It is already published.';
        return null;
      }
      if (['draft', 'live', 'paused', 'active', 'scheduled'].indexOf(p.state) < 0) return 'Unknown state.';
      if (o.kind === 'paid' && p.state === 'active') { var bad = X.readiness(w, o).filter(function (r) { return !r.pass; })[0]; if (bad) return 'Not ready: ' + bad.label.toLowerCase() + '. ' + bad.detail; }
      return null;
    },
    reduce: function (w, p, ctx) {
      var o = clone(X.get(w, p.id));
      if (o.kind === 'post') { o.status = p.state; if (p.approve) o.approved = true; if (isNum(p.scheduledTick)) o.scheduledTick = p.scheduledTick; }
      else if (o.kind === 'paid') o.state = p.state === 'live' ? 'active' : p.state;
      else o.state = p.state;
      o.tick = ctx.tick; putObj(w, o);
    },
    inverse: function (w, p) { var o = X.get(w, p.id); return o ? [{ type: 'chx/restore', payload: { obj: clone(o) } }] : []; },
    describe: function (w, p) { var o = X.get(w, p.id); return 'You set ' + (o ? str(o.title || o.name || o.text).slice(0, 40) : 'an item') + ' to ' + (X.STATE_WORD[p.state] || p.state).toLowerCase() + (p.approve ? ' and approved it' : ''); }
  });

  /* ======================= in-app: who wins (CHN-5) ======================= */
  // winner(world, trigger, now) -> { winner, losers: [{ o, why }], sentence }
  X.inappWinner = function (w, trigger, now) {
    var live = X.list(w, 'inapp').filter(function (o) { return o.state === 'live' && o.trigger === trigger && o.format !== 'card' && (!isNum(o.expiryDay) || isNum(now) === false || o.expiryDay * 24 >= now); });
    live.sort(function (a, b) { return (a.priority - b.priority) || (a.id < b.id ? -1 : 1); });
    if (!live.length) return { winner: null, losers: [], sentence: 'Nothing is live for “' + (X.TRIGGERS[trigger] || trigger) + '”.' };
    var win = live[0], losers = live.slice(1).map(function (o) { return { o: o, why: o.priority === win.priority ? 'same priority; “' + win.title + '” was made first' : 'priority ' + o.priority + ' is lower than ' + win.priority }; });
    return { winner: win, losers: losers, sentence: losers.length ? '“' + win.title + '” is shown (priority ' + win.priority + '); ' + losers.map(function (l) { return '“' + l.o.title + '” waits: ' + l.why; }).join('; ') + '. Only one is shown at a time.' : '“' + win.title + '” is shown (priority ' + win.priority + ').' };
  };

  /* ======================= web push permission health (CHN-6) ======================= */
  X.permissionHealth = function (w) {
    var P = w.profiles, n = P.n, push = 0, i;
    for (i = 0; i < n; i++) if ((P.consent[i] & 4) && !(P.unsub[i] & 4)) push++;
    var share = n ? push / n : 0;
    // Illustrative sample split by browser: the real numbers come from the web push script once it is connected.
    var rows = [['Chrome (desktop)', 1.0, true], ['Edge (desktop)', 0.7, true], ['Firefox (desktop)', 0.55, true], ['Safari (Mac)', 0.5, true], ['Safari (iPhone, after Add to Home Screen)', 0.2, true], ['Chrome (Android)', 0.9, true]];
    return { real: isReal(w), optedIn: share, rows: rows.map(function (r) { return { browser: r[0], pct: Math.min(0.95, share * r[1]), supported: r[2] }; }) };
  };

  /* ======================= audience sync to ad platforms (AUD-3) ======================= */
  // Match rate: illustrative in the sample (a stable number per audience and key set); a real workspace uses what the platform reports.
  X.matchRate = function (segId, keys) {
    var base = 0.5 + (fnv('match|' + segId) % 18) / 100, k = arr(keys), r = base;   // 50 to 67%
    if (k.indexOf('phone') >= 0 && k.indexOf('email') >= 0) r = base * 1.28; else if (k.indexOf('phone') >= 0) r = base * 0.8;
    return Math.min(0.92, Math.round(r * 100) / 100);
  };
  X.syncKey = function (segId, platform) { return segId + '|' + platform; };
  X.syncOf = function (w, segId, platform) { return slice(w).syncs[X.syncKey(segId, platform)] || null; };
  // plan(world, segId, platform, keys) -> { size, matchRate, active, minSize, tooSmall, warn, text }
  X.syncPlan = function (w, segId, platform, keys) {
    var s = w.segments && w.segments.byId[segId], size = s && isNum(s.count) ? s.count : 0, mr = X.matchRate(segId, keys), min = X.MIN_AUDIENCE[platform] || 1000;
    var active = Math.round(size * mr), tooSmall = active < min;
    var text = tooSmall ? 'Too small for ' + (platform === 'google' ? 'Google Customer Match (about ' + min.toLocaleString('en-US') + ' recommended)' : 'Meta (check Meta’s minimum; it is not confirmed here)') + '. ' + active + ' of ' + size + ' people would match.'
      : active.toLocaleString('en-US') + ' of ' + size.toLocaleString('en-US') + ' people would match (' + Math.round(mr * 100) + '%).';
    if (tooSmall && keys.indexOf('phone') < 0) text += ' Adding phone as a second key raises the list by about 28%, as Google reports.';
    return { size: size, matchRate: mr, active: active, minSize: min, tooSmall: tooSmall, text: text };
  };
  C.define('chx/syncAudience', {
    by: ['user', 'agent:audience', 'agent:lifecycle'], label: 'Sync an audience to an ad platform',
    entity: function (p) { return p && p.audienceId ? { kind: 'segment', id: p.audienceId } : undefined; },
    validate: function (w, p, ctx) {
      var e = roleErr(ctx, 'schedule', 'sync audiences'); if (e) return e;
      if (!isObj(p) || !(w.segments && w.segments.byId[p.audienceId])) return 'Pick an audience that exists.';
      if (!X.PLATFORMS[p.platform]) return 'Pick Google or Meta.';
      if (!arr(p.keys).length || arr(p.keys).some(function (k) { return k !== 'email' && k !== 'phone'; })) return 'Pick email, phone or both.';
      return null;
    },
    reduce: function (w, p, ctx) {
      var pl = X.syncPlan(w, p.audienceId, p.platform, p.keys), key = X.syncKey(p.audienceId, p.platform), prev = slice(w).syncs[key] || {}, syncs = assign({}, slice(w).syncs), rec;
      var real = isReal(w);
      if (real) rec = { audienceId: p.audienceId, platform: p.platform, keys: p.keys.slice(), state: 'error', error: 'Not connected. Connect ' + X.PLATFORMS[p.platform] + ' under Data, Sources first; nothing was sent.', lastTick: ctx.tick, errors: (prev.errors || 0) + 1 };
      else if (pl.size < 100) rec = { audienceId: p.audienceId, platform: p.platform, keys: p.keys.slice(), state: 'error', error: 'The platform rejected the list: only ' + pl.size + ' people. It needs at least a few hundred to build an audience.', lastTick: ctx.tick, errors: (prev.errors || 0) + 1 };
      else rec = { audienceId: p.audienceId, platform: p.platform, keys: p.keys.slice(), state: 'synced', matchRate: pl.matchRate, active: pl.active, size: pl.size, added: Math.max(0, pl.active - (prev.active || 0)), removed: Math.max(0, (prev.active || 0) - pl.active), lastTick: ctx.tick, errors: prev.errors || 0, tooSmall: pl.tooSmall };
      syncs[key] = rec; put(w, { syncs: syncs });
    },
    inverse: function (w, p) { var prev = slice(w).syncs[X.syncKey(p.audienceId, p.platform)]; return [{ type: 'chx/restoreSync', payload: { key: X.syncKey(p.audienceId, p.platform), rec: prev ? clone(prev) : null } }]; },
    describe: function (w, p) { var s = w.segments.byId[p.audienceId]; return 'You synced “' + (s ? s.name : p.audienceId) + '” to ' + (X.PLATFORMS[p.platform] || 'an ad platform') + ' by ' + p.keys.join(' and '); }
  });
  C.define('chx/restoreSync', {
    by: ['user'], label: 'Restore sync', validate: function (w, p) { return isObj(p) && str(p.key) ? null : 'Nothing to restore.'; },
    reduce: function (w, p) { var syncs = assign({}, slice(w).syncs); if (p.rec) syncs[p.key] = clone(p.rec); else delete syncs[p.key]; put(w, { syncs: syncs }); },
    inverse: function (w, p) { var prev = slice(w).syncs[p.key]; return [{ type: 'chx/restoreSync', payload: { key: p.key, rec: prev ? clone(prev) : null } }]; },
    describe: function () { return 'Restored the ad platform sync'; }
  });
  X.syncErrors = function (w) { var s = slice(w).syncs; return Object.keys(s).sort().map(function (k) { return s[k]; }).filter(function (r) { return r.state === 'error'; }); };

  /* ======================= pacing: a daily budget is an average (PAD-3) ======================= */
  // paceInfo(obj) -> { avg, today, ratio, alert, projectedEnd }
  X.paceInfo = function (o) {
    var d = arr(o && o.daily), avg = o ? (o.budgetMode === 'daily' ? o.budget : o.budget / 30) : 0, today = d.length ? d[d.length - 1] : 0, total = d.reduce(function (a, b) { return a + b; }, 0);
    var ratio = avg > 0 ? today / avg : 0;
    return { avg: avg, today: today, ratio: ratio, alert: ratio > 2, spent: total, projectedEnd: o && o.budgetMode === 'lifetime' ? (d.length ? total / d.length * 30 : 0) : avg * 30,
      sentence: ratio > 1 && ratio <= 2 ? 'Today ran at ' + ratio.toFixed(1) + ' times the daily average. That is normal: the platform treats a daily budget as an average and may spend up to twice it on one day.' : ratio > 2 ? 'Today ran at ' + ratio.toFixed(1) + ' times the daily average, more than the platform normally allows. Check the account.' : '' };
  };

  /* ======================= the daily roll for the sample (a logged sim action) ======================= */
  C.define('chx/tick', {
    by: ['sim'], label: 'Advance channel items one day',
    validate: function (w, p) { return isObj(p) && isInt(p.day) ? null : 'A day is needed.'; },
    reduce: function (w, p, ctx) {
      if (isReal(w)) return;   // nothing is simulated in a real workspace
      var s = slice(w), byId = assign({}, s.objs.byId), changed = false, d = p.day, endTick = (d + 1) * 24;
      s.objs.order.forEach(function (id) {
        var o = byId[id];
        if (!o) return;
        var n = clone(o), h = fnv(id + '|' + d), reach, bits;
        if (n.kind === 'post' && n.status === 'scheduled' && isNum(n.scheduledTick) && n.scheduledTick < endTick) {
          n.status = 'published'; n.publishedTick = n.scheduledTick;
          n.stats = { impressions: 900 + (h % 4200), engagements: 40 + (h >> 4) % 260, clicks: 5 + (h >> 9) % 90 };
          changed = true; byId[id] = n;
        } else if (n.kind === 'paid' && n.state === 'active') {
          var cpa = { social: 9, search: 12, display: 14 }[n.format] || 10, spend = 0;
          n.groups.forEach(function (g, gi) {
            var hh = fnv(id + '|' + g.id + '|' + d), f = 0.75 + (hh % 50) / 100, big = (hh >> 8) % 11 === 0;
            var gb = n.budgetMode === 'daily' ? g.budget : g.budget / 30, sp = gb * (big ? 1.6 : f);
            spend += sp;
            var ev = Math.round(sp / cpa), L = g.learning;
            if (L.state === 'learning' || L.state === 'learned') { L.events += ev; if (L.events >= L.needed) L.state = 'learned'; else if (d * 24 - L.resetTick > X.LEARN.windowDays * 24 && L.events < L.needed) L.state = 'limited'; }
            void gi;
          });
          n.daily = n.daily.concat([Math.round(spend * 100) / 100]).slice(-14);
          changed = true; byId[id] = n;
        } else if ((n.kind === 'mms' || n.kind === 'webpush' || n.kind === 'inapp') && (n.state === 'scheduled' || n.state === 'live')) {
          bits = n.audienceId && MC.segments && MC.segments.members ? MC.segments.members(w, n.audienceId) : null;
          reach = X.reachFor(w, n, bits);
          if (n.kind === 'mms' && n.state === 'scheduled' && isNum(n.scheduledTick) && n.scheduledTick < endTick) {
            n.state = 'sent'; n.stats = { sent: reach, delivered: Math.round(reach * 0.97), clicks: Math.round(reach * 0.06), cost: Math.round(reach * 0.045 * 3 * 100) / 100 };
            changed = true; byId[id] = n;
          } else if (n.kind !== 'mms' && n.state === 'live') {
            var st = n.stats || { sent: 0, delivered: 0, clicks: 0 }, daySent = Math.round(reach * (n.kind === 'inapp' ? 0.22 : 0.08) * (0.8 + (h % 40) / 100));
            if (n.kind === 'inapp') { var wn = X.inappWinner(w, n.trigger, d * 24); if (wn.winner && wn.winner.id !== n.id && n.format !== 'card') daySent = 0; }
            n.stats = { sent: st.sent + daySent, delivered: st.delivered + Math.round(daySent * 0.97), clicks: st.clicks + Math.round(daySent * 0.05) };
            changed = true; byId[id] = n;
          }
        }
      });
      if (changed) put(w, { objs: { byId: byId, order: s.objs.order } });
      void ctx;
    },
    inverse: function () { return []; },
    describe: function () { return 'Channel items advanced one day'; }
  });
  // People an item can reach today: consented people in its audience on its channel.
  X.reachFor = function (w, o, bits) {
    var P = w.profiles, ch = o.kind === 'mms' ? 'mms' : (o.kind === 'webpush' ? 'webpush' : 'inapp'), n = 0, i;
    for (i = 0; i < P.n; i++) { if (bits && !bits[i]) continue; if (X.consentOf(w, i, ch).ok) n++; }
    return n;
  };
  // Called by the sim at the end of each day roll.
  X.onDay = function (w, d, tick) {
    if (isReal(w) || !slice(w).objs.order.length) return;
    C.apply(w, { type: 'chx/tick', payload: { day: d } }, { origin: 'sim', tick: tick });
  };

  /* ======================= send kind per campaign (CMP-1) and its exemptions ======================= */
  X.SEND_KINDS = [
    { id: 'oneoff', label: 'One-off', sentence: 'A single send on a date you choose, to an audience, with a holdout to measure it.' },
    { id: 'recurring', label: 'Recurring', sentence: 'Goes out again on a schedule, for example every Monday.' },
    { id: 'event', label: 'Triggered by an event', sentence: 'Sent to each person when they do something, such as abandon a cart.' },
    { id: 'transactional', label: 'Transactional', sentence: 'An order or shipping message the person expects. Not held back by caps, and never promotional.' }
  ];
  X.sendKindOf = function (c) { return c ? (c.sendKind || (c.kind === 'transactional' || (c.cap && c.cap.transactional) ? 'transactional' : (c.program ? 'event' : 'oneoff'))) : 'oneoff'; };
  // What changes with the answer: which parts of the set-up show.
  X.sendKindShows = function (kind) { return { audienceSize: kind !== 'transactional', offer: kind !== 'transactional', schedule: kind === 'oneoff' || kind === 'recurring', holdout: kind === 'oneoff' || kind === 'recurring', trigger: kind === 'event' }; };
  C.define('chx/setSendKind', {
    by: ['user', 'agent:planner'], label: 'Say what kind of send this is',
    entity: function (p) { return p ? { kind: 'campaign', id: p.id } : undefined; },
    validate: function (w, p, ctx) {
      var e = roleErr(ctx, 'schedule', 'change campaigns'); if (e) return e;
      var c = camp(w, p && p.id); if (!c) return 'That campaign no longer exists.';
      if (!X.SEND_KINDS.some(function (k) { return k.id === p.kind; })) return 'Pick one-off, recurring, triggered by an event, or transactional.';
      if (c.status !== 'draft' && c.status !== 'scheduled') return 'The kind of send is set before a campaign starts.';
      if (p.kind === 'transactional' && c.offer && c.offer !== 'none') return 'A transactional message can’t carry an offer. Remove the offer first.';
      return null;
    },
    reduce: function (w, p, ctx) {
      var c = camp(w, p.id), patch = { sendKind: p.kind };
      if (p.kind === 'transactional') { patch.kind = 'transactional'; patch.cap = assign({}, c.cap, { transactional: true }); patch.exemptions = { caps: true, marketingConsent: false, note: 'Set by “transactional”' }; }
      else { if (c.kind === 'transactional') patch.kind = 'campaign'; if (c.cap && c.cap.transactional) { var cp = assign({}, c.cap); delete cp.transactional; patch.cap = Object.keys(cp).length ? cp : undefined; } patch.exemptions = undefined; }
      var nc = H.stamp(c, ctx, patch);
      Object.keys(patch).forEach(function (k) { if (patch[k] === undefined) delete nc[k]; });
      H.putIn(w, 'campaigns', nc);
    },
    inverse: function (w, p) { var c = camp(w, p.id); return c ? [{ type: 'chx/restoreKind', payload: { id: p.id, snap: { sendKind: c.sendKind === undefined ? null : c.sendKind, kind: c.kind === undefined ? null : c.kind, cap: c.cap ? clone(c.cap) : null, exemptions: c.exemptions ? clone(c.exemptions) : null } } }] : []; },
    describe: function (w, p) { var c = camp(w, p.id), k = X.SEND_KINDS.filter(function (x) { return x.id === p.kind; })[0]; return 'You set “' + (c ? c.name : p.id) + '” as ' + (k ? k.label.toLowerCase() : p.kind) + (p.kind === 'transactional' ? ' (exempt from caps; marketing consent still applies for promotional content)' : ''); }
  });
  C.define('chx/restoreKind', {
    by: ['user'], label: 'Restore kind of send', validate: function (w, p) { return camp(w, p && p.id) && isObj(p.snap) ? null : 'Nothing to restore.'; },
    reduce: function (w, p, ctx) {
      var c = camp(w, p.id), nc = H.stamp(c, ctx, {});
      ['sendKind', 'kind', 'cap', 'exemptions'].forEach(function (k) { if (p.snap[k] === null || p.snap[k] === undefined) delete nc[k]; else nc[k] = clone(p.snap[k]); });
      H.putIn(w, 'campaigns', nc);
    },
    inverse: function (w, p) { var c = camp(w, p.id); return c ? [{ type: 'chx/restoreKind', payload: { id: p.id, snap: { sendKind: c.sendKind === undefined ? null : c.sendKind, kind: c.kind === undefined ? null : c.kind, cap: c.cap ? clone(c.cap) : null, exemptions: c.exemptions ? clone(c.exemptions) : null } } }] : []; },
    describe: function () { return 'Restored the kind of send'; }
  });

  /* ======================= webhook and journey error queue (JRN-6) ======================= */
  // Retried steps are remembered so the queue shows what is left. key = campaignId|stepId
  X.hookKey = function (cid, sid) { return cid + '|' + sid; };
  X.hookQueue = function (w, cid) {
    var c = camp(w, cid), E = w.enroll && w.enroll[cid], steps = c && c.journey && c.journey.steps || [], out = [];
    if (!E || !E.stat) return out;
    steps.forEach(function (s) {
      if (s.type !== 'webhook' && s.type !== 'sync') return;
      var st = E.stat[s.id], failed = st && st.br ? (st.br.failed || 0) : 0, retried = (slice(w).hooks[X.hookKey(cid, s.id)] || { n: 0 }).n;
      var left = Math.max(0, failed - retried);
      if (left > 0) out.push({ stepId: s.id, label: s.label || s.type, kind: s.type, failed: failed, left: left, retried: retried, url: s.type === 'webhook' ? s.url : null, error: s.type === 'webhook' ? 'The address did not answer with success.' : 'The platform rejected the list.' });
    });
    return out;
  };
  C.define('chx/retryHook', {
    by: ['user'], label: 'Retry failed calls',
    validate: function (w, p, ctx) { var e = roleErr(ctx, 'schedule', 'retry calls'); if (e) return e; return X.hookQueue(w, p && p.campaignId).some(function (q) { return q.stepId === p.stepId; }) ? null : 'Nothing is waiting to retry on that step.'; },
    reduce: function (w, p) { var hooks = assign({}, slice(w).hooks), k = X.hookKey(p.campaignId, p.stepId), q = X.hookQueue(w, p.campaignId).filter(function (x) { return x.stepId === p.stepId; })[0]; hooks[k] = { n: (hooks[k] ? hooks[k].n : 0) + (q ? q.left : 0) }; put(w, { hooks: hooks }); },
    inverse: function (w, p) { var k = X.hookKey(p.campaignId, p.stepId), cur = slice(w).hooks[k]; return [{ type: 'chx/restoreHook', payload: { key: k, n: cur ? cur.n : 0 } }]; },
    describe: function () { return 'You retried the failed calls on a journey step'; }
  });
  C.define('chx/restoreHook', {
    by: ['user'], label: 'Restore retry', validate: function (w, p) { return isObj(p) ? null : 'Nothing to restore.'; },
    reduce: function (w, p) { var hooks = assign({}, slice(w).hooks); hooks[p.key] = { n: p.n }; put(w, { hooks: hooks }); },
    inverse: function (w, p) { var cur = slice(w).hooks[p.key]; return [{ type: 'chx/restoreHook', payload: { key: p.key, n: cur ? cur.n : 0 } }]; },
    describe: function () { return 'Restored the retry count'; }
  });
  // Deterministic outcome of one webhook call in the sample: an address containing "fail" or "down" never succeeds; others succeed.
  X.hookOk = function (url, personId) { return !/(fail|down|error)/i.test(String(url || '')) && (fnv(String(url) + '|' + personId) % 100) >= 2; };

  if (C.UNDO_TABLE) {
    C.UNDO_TABLE['chx/setQuiet'] = ['setting', 'restores the previous quiet-hours rules'];
    C.UNDO_TABLE['chx/put'] = ['create', 'restores or removes the item'];
    C.UNDO_TABLE['chx/remove'] = ['setting', 'brings the item back'];
    C.UNDO_TABLE['chx/setState'] = ['setting', 'restores the previous state'];
    C.UNDO_TABLE['chx/syncAudience'] = ['setting', 'restores the previous sync'];
    C.UNDO_TABLE['chx/setSendKind'] = ['setting', 'restores the previous kind of send'];
    C.UNDO_TABLE['chx/retryHook'] = ['setting', 'restores the retry count'];
  }
})();
