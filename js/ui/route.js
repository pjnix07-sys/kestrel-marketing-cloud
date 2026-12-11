/* Marketing Cloud - MC.ui.Route: a goal drawn as a route (docs/DESIGN-DIRECTION.md, "The route").
   Real state only: the goal's plan steps, what they made (audience, messages, campaign, budget), the open decision and the
   progress metric. The travelled part of the path is thick moss; what is ahead is dotted. One station per finished or running
   step that produced something, each showing the real thing (dot swarm, email thumbnail, text bubble, budget bar) and one line,
   "<Agent> <did what>". An open decision is the fork: an orange node and one dotted branch per option, with the ask card at the
   fork holding the question and the options as buttons. The end is "<target> by <deadline>".
   No randomness and no playback: the layout is a pure function of the model and the width (MC.route.layout), so the same goal
   at the same width always draws the same route. Under 640 px the route runs top to bottom.
   Exports: MC.route {model, pace, layout}, MC.ui.Route, MC.ui.RoutePace, MC.ui.MiniRoute. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.ui = MC.ui || {};
  var RT = MC.route = MC.route || {};
  var EMPTY = [], DASH = '–';

  function html() { return MC.html.apply(null, arguments); }
  function React() { return window.React; }
  function fin(x) { return typeof x === 'number' && isFinite(x); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function r1(x) { return Math.round(x * 10) / 10; }
  function L() { return MC.lead || {}; }
  function num(n) { return fin(n) ? (MC.fmt && MC.fmt.num ? MC.fmt.num(Math.round(n)) : String(Math.round(n))) : DASH; }
  function money(n) { return fin(n) ? (MC.fmt && MC.fmt.money ? MC.fmt.money(n) : '$' + Math.round(n)) : DASH; }
  function trunc(s, n) { s = String(s || ''); return s.length > n ? MC.util.balanceQuotes(s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…') : s; }
  function lcFirst(s) { s = String(s || ''); return /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s; }
  function agentName(id) { return L().agentName ? L().agentName(id) : (MC.ui && MC.ui.agentName ? MC.ui.agentName(id) : id); }
  function Mark(p) { var C = MC.ui && MC.ui.AgentMark; return C ? html`<${C} id=${p.id} size=${p.size || 14} />` : null; }
  function dayShort(d) { try { return L().dayShort(d); } catch (e) { return 'day ' + d; } }
  function chLabel(ch) { return (MC.CH && MC.CH.LABEL && MC.CH.LABEL[ch]) || ch; }
  function joinWords(a) { return a.length < 2 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  var SAMPLE = { first_name: 'Sam', product: 'the Ridgeline Jacket', offer: '15% off', link: 'fernway.example/shop' };
  function plainTokens(t) { return String(t || '').replace(/\{(\w+)(?:\|([^}]*))?\}/g, function (x, n, fb) { return SAMPLE[n] || fb || n.replace(/_/g, ' '); }); }
  function openAsksOf(m) { return (m.asks || EMPTY).filter(function (a) { return a.status === 'open'; }); }

  /* ======================= model: what the route shows, from the live world ======================= */
  function campaignOf(w, m, step) {
    var arts = m.artifacts || EMPTY, i, id = null;
    if (step && step.artifact && step.artifact.kind === 'campaign' && w.campaigns.byId[step.artifact.id]) return w.campaigns.byId[step.artifact.id];
    for (i = 0; i < arts.length; i++) if (arts[i].kind === 'campaign' && w.campaigns.byId[arts[i].id]) { id = arts[i].id; break; }
    if (!id && m.data && m.data.campaignId && w.campaigns.byId[m.data.campaignId]) id = m.data.campaignId;
    return id ? w.campaigns.byId[id] : null;
  }
  function segmentOf(w, m, step) {
    var arts = m.artifacts || EMPTY, i;
    if (step && step.artifact && step.artifact.kind === 'segment' && w.segments.byId[step.artifact.id]) return w.segments.byId[step.artifact.id];
    for (i = 0; i < arts.length; i++) if (arts[i].kind === 'segment' && w.segments.byId[arts[i].id]) return w.segments.byId[arts[i].id];
    return null;
  }
  function variantsOf(w, c) { try { return c && MC.catalog ? MC.catalog.variantsOf(w, c.id).filter(function (v) { return v.status !== 'retired'; }) : EMPTY; } catch (e) { return EMPTY; } }
  function metricsOf(w, m) { try { return MC.metrics && MC.metrics.mission ? MC.metrics.mission(w, m.id) : null; } catch (e) { return null; } }
  function fm(m, v) { return L().fmtMetric ? L().fmtMetric(m.objective.metric, v) : num(v); }

  var STEP_KIND = { audience: 'segment', widen: 'segment', copy: 'message', rewrite: 'message', campaign: 'campaign', pacer: 'budget', budget: 'budget' };
  var MAX_STATIONS = 8;

  function verbFor(kind, working, w, c, vs) {
    if (kind === 'segment') return working ? 'is finding the audience' : 'found the audience';
    if (kind === 'message') {
      var ids = {}, n;
      vs.forEach(function (v) { ids[v.messageId || v.id] = 1; });
      n = Object.keys(ids).length;
      return working ? 'is writing the messages' : (n ? 'wrote ' + n + (n === 1 ? ' message' : ' messages') : 'wrote the messages');
    }
    if (kind === 'campaign') {
      if (working) return 'is setting up the campaign';
      return { live: 'launched the campaign', completed: 'ran the campaign', scheduled: 'scheduled the campaign' }[c && c.status] || 'drafted the campaign';
    }
    return working ? 'is shifting spend' : 'split the budget';
  }

  // Stations in plan order: one per finished or running step that produced something; a later step of the same kind replaces an earlier one.
  RT.stations = function (w, m) {
    var out = [], hasMsg = false;
    (m.plan || EMPTY).forEach(function (s) {
      var kind = STEP_KIND[s.kind], working = s.status === 'working', c, seg, vs, i;
      if (!kind || (s.status !== 'done' && !working)) return;
      c = campaignOf(w, m, s); seg = kind === 'segment' ? segmentOf(w, m, s) : null; vs = kind === 'message' ? variantsOf(w, campaignOf(w, m)) : EMPTY;
      if (!working) {
        if (kind === 'segment' && !seg) return;
        if (kind === 'message' && !vs.length) return;
        if (kind === 'campaign' && !c) return;
        if (kind === 'budget' && !(c && c.budget && c.budget.total > 0)) return;
      }
      for (i = out.length - 1; i >= 0; i--) if (out[i].kind === kind) out.splice(i, 1);
      out.push({ key: s.id, stepId: s.id, agentId: s.agentId, status: working ? 'working' : 'done', kind: kind, verb: verbFor(kind, working, w, kind === 'message' ? campaignOf(w, m) : c, vs), segId: seg ? seg.id : null, campId: (kind === 'message' ? campaignOf(w, m) : c) ? (kind === 'message' ? campaignOf(w, m) : c).id : null });
    });
    out.forEach(function (x) { if (x.kind === 'message') hasMsg = true; });
    out.forEach(function (x) { x.mail = x.kind === 'message' || (x.kind === 'campaign' && !hasMsg); });
    return out.slice(-MAX_STATIONS);
  };

  var NOUN_DONE = { reactivations: 'won back', revenue: 'in revenue', orders: 'orders', signups: 'new sign-ups', unsubs: 'unsubscribes' };
  // The big number and its short label, in the goal's own metric: "57" / "won back so far, 343 to go".
  RT.pace = function (w, m) {
    var o = m.objective || {}, r = metricsOf(w, m), value = r && fin(r.value) ? r.value : (m.progress ? m.progress.value : 0), target = r && fin(r.target) ? r.target : o.target;
    var rest = Math.max(0, target - value), over = o.direction === 'atMost', word = NOUN_DONE[o.metric] || (L().metricNoun ? L().metricNoun(o.metric) : 'so far'), label;
    if (m.status === 'done' || (r && (r.band === 'met' || r.band === 'missed'))) {
      var met = over ? value <= target : value >= target;
      label = word + ' in the end, ' + (met ? 'goal met' : fm(m, rest) + (over ? ' over the limit' : ' short'));
    } else if (over) label = word + ' so far, limit ' + fm(m, target);
    else label = word + ' so far, ' + fm(m, rest) + ' to go';
    return { value: value, target: target, text: fm(m, value), label: label, pct: target > 0 ? clamp(value / target, 0, 1) : 0 };
  };

  RT.model = function (w, m) {
    var o = m.objective || {}, asks = openAsksOf(m), ask = asks[0] || null, over = m.status === 'done' || m.status === 'stopped';
    var noun = L().metricNoun ? L().metricNoun(o.metric) : '', day = fin(o.by) ? dayShort(o.by) : '', pace = RT.pace(w, m), end;
    end = o.direction === 'atMost' ? 'Under ' + fm(m, o.target) + (day ? ' through ' + day : '') : fm(m, o.target) + (o.metric === 'revenue' ? '' : ' ' + noun) + (day ? ' by ' + day : '');
    return { m: m, stations: RT.stations(w, m), ask: ask, asks: asks, over: over, pace: pace, endText: end.trim(), endSub: over ? (m.status === 'stopped' ? 'stopped' : 'where the route ended') : '' };
  };

  /* ======================= layout: a pure function of the model and the width ======================= */
  function smooth(pts) {   // S-curves with level tangents: x only ever increases, so the line never loops
    var d = 'M' + r1(pts[0].x) + ' ' + r1(pts[0].y), i, a, b, mx;
    for (i = 1; i < pts.length; i++) { a = pts[i - 1]; b = pts[i]; mx = (a.x + b.x) / 2; d += ' C' + r1(mx) + ' ' + r1(a.y) + ' ' + r1(mx) + ' ' + r1(b.y) + ' ' + r1(b.x) + ' ' + r1(b.y); }
    return d;
  }
  function bez(a, b, t) {   // the point at t on smooth(a, b)
    var mx = (a.x + b.x) / 2, u = 1 - t;
    return { x: u * u * u * a.x + 3 * u * u * t * mx + 3 * u * t * t * mx + t * t * t * b.x, y: u * u * u * a.y + 3 * u * u * t * a.y + 3 * u * t * t * b.y + t * t * t * b.y };
  }
  var BAND = 30, WIGGLE = 14;

  RT.layout = function (mod, W, compact, extra) {
    var n = mod.stations.length, fork = !!mod.ask, cardMax = compact ? 128 : 178, zoneW = fork && !compact && W >= 980 ? 344 : 0;
    var xStart = 16, xf = fork ? (zoneW ? W - zoneW - 36 : Math.max(220, W - 300)) : 0, stationsEnd = fork ? xf - 28 : W - 140 - 24;
    var usable = Math.max(60, stationsEnd - xStart - 20), slot = n ? usable / n : usable;
    var alt = n > 1 && (!compact || slot < 165), cardW = n ? clamp(alt ? 2 * slot - 14 : slot - 14, 0, 236) : 0;
    if (W < 640 || (n && cardW < 104)) return { mode: 'v' };
    var i, st = [], hasAbove = false, hasBelow = false, side, x, limitR = zoneW ? W - zoneW - 12 : W - 8;
    for (i = 0; i < n; i++) {
      side = alt ? (i % 2 === 0 ? 'below' : 'above') : 'above';
      if (side === 'above') hasAbove = true; else hasBelow = true;
      x = xStart + 10 + slot * (i + 0.5);
      st.push({ i: i, side: side, x: r1(x), left: r1(clamp(x - cardW / 2, 4, Math.max(4, limitR - cardW))) });
    }
    /* lane Q: a station can be taller than the budget (its label wraps to three lines in a narrow card, its thumbnail has a two-line caption). Route measures the
       stops after drawing and passes what is missing as `extra`, so a label never runs over the goal's title or status line above the route. */
    var topPad = hasAbove ? cardMax + ((extra && extra.above) || 0) + BAND + 14 : 56, botPad = hasBelow ? cardMax + ((extra && extra.below) || 0) + BAND + 14 : (fork ? (compact ? 134 : 124) : 56);
    var yMid = topPad, H = topPad + botPad;
    if (fork && zoneW) H = Math.max(H, 470);
    st.forEach(function (s, j) {
      var flip = alt ? s.side === 'below' : j % 2 === 1;
      s.y = yMid + (flip ? -WIGGLE : WIGGLE);
      s.edge = s.side === 'above' ? yMid - BAND : yMid + BAND;   // the card's inner edge
      s.cssTop = s.side === 'below' ? r1(s.edge) : null;
      s.cssBottom = s.side === 'above' ? r1(H - s.edge) : null;
    });
    var P0 = { x: xStart, y: yMid }, pts = [P0].concat(st.map(function (s) { return { x: s.x, y: s.y }; }));
    var g = { mode: 'h', W: W, H: H, yMid: yMid, cardW: cardW, stations: st, zoneW: zoneW, start: P0, alt: alt };
    if (fork) {
      var F = { x: xf, y: yMid }, E = { x: W - 28, y: H - 56 };
      pts.push(F);
      g.fork = F; g.end = E; g.done = smooth(pts);
      g.branches = mod.asks[0].options.slice(0, 3).map(function (o, k) {
        var T = k === 0 ? E : { x: xf + (E.x - xf) * (0.4 + 0.14 * (k - 1)), y: H - 22 }, dx = T.x - xf;
        var c1 = { x: xf, y: yMid + (k === 0 ? 120 : 70) }, c2 = { x: T.x - Math.min(150, dx * 0.55), y: T.y }, t = k === 0 ? 0.8 : 0.5, u = 1 - t;
        var chip = { x: u * u * u * xf + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * T.x, y: u * u * u * yMid + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * T.y };
        return { k: k, label: o, d: 'M' + r1(xf) + ' ' + r1(yMid) + ' C' + r1(c1.x) + ' ' + r1(c1.y) + ' ' + r1(c2.x) + ' ' + r1(c2.y) + ' ' + r1(T.x) + ' ' + r1(T.y), tip: T, chip: { x: r1(chip.x), y: r1(chip.y) }, main: k === 0 };
      });
      g.ahead = null;
      g.endLabel = { side: 'below', top: r1(E.y + 16) };
    } else {
      var E2 = { x: W - 28, y: yMid }, last = st.length ? st[st.length - 1] : null;
      g.end = E2;
      if (mod.over) { pts.push(E2); g.done = smooth(pts); g.ahead = null; } else {
        g.done = pts.length > 1 ? smooth(pts) : null;
        g.ahead = smooth([pts[pts.length - 1], E2]);
      }
      g.endLabel = last && last.side === 'above' ? { side: 'below', top: r1(yMid + 18) } : { side: 'above', bottom: r1(H - (yMid - 18)) };
    }
    // faint contour lines: structure under the route (fixed shapes, scaled to the box)
    g.contours = [0.1, 0.2, 0.9].map(function (f, k) {
      var y0 = H * f, a = (k % 2 ? -1 : 1) * H * 0.05;
      return 'M-20 ' + r1(y0) + ' C' + r1(W * 0.22) + ' ' + r1(y0 + a * 2) + ' ' + r1(W * 0.4) + ' ' + r1(y0 - a) + ' ' + r1(W * 0.62) + ' ' + r1(y0 + a) + ' S' + r1(W * 0.9) + ' ' + r1(y0 - a * 1.4) + ' ' + r1(W + 20) + ' ' + r1(y0 + a * 0.6);
    });
    return g;
  };

  /* ======================= the real things at each station ======================= */
  function Swarm(p) {
    var seg = p.seg, count = seg ? seg.count : 0, cap = p.compact ? 32 : 48, dots = clamp(Math.round(count), 1, cap), items = [], i;
    var aud = p.m.data && p.m.data.audience, au = seg && MC.metrics && MC.metrics.audience ? MC.metrics.audience(p.w || MC.store.getState(), seg.id, { channel: (aud && aud.primary) || 'email' }) : null;
    var share = au ? au.share : 1;
    var lit = Math.round(dots * share), reach = au ? au.reachable : Math.round(count * share);
    for (i = 0; i < dots; i++) items.push(html`<i key=${i} className=${i < lit ? '' : 'no'}></i>`);
    var cap0 = html`<p className="rt-cap"><b>${num(au ? au.size : count)}</b> people${au ? html`, <b>${num(reach)}</b> reachable by ${(aud && aud.primary) || 'email'}` : ''}</p>`;
    var Fig = p.agent && au && MC.ui && MC.ui.Fig;   /* Round 6: tap the count, "how was this counted?" (only where the page has an agent pane to answer in) */
    return html`<div className="rt-thing"><div className="rt-swarm" aria-hidden="true">${items}</div>
      ${Fig ? html`<${Fig} agent=${p.agent} spec=${{ k: 'audience', id: seg.id, ch: (aud && aud.primary) || 'email' }} className="fig-block">${cap0}<//>` : cap0}</div>`;
  }
  function MailThumb(p) {
    var v = p.variants.filter(function (x) { return x.channel === 'email'; })[0] || p.variants[0], f = (v && v.fields) || {}, Scene = MC.ui && MC.ui.Scene;
    var subj = plainTokens(f.subject || f.headline || f.socialHeadline || f.pushTitle || (v && v.name) || '');
    if (v && v.channel !== 'email') return html`<${Bubble} text=${f.sms || f.pushBody || f.socialText || f.body || subj} />`;
    return html`<div className="rt-mail" aria-hidden="true"><div className="rt-subj">${trunc(subj, 52)}</div>
      <div className="rt-hero">${Scene && f.imageId ? html`<${Scene} imageId=${f.imageId} style=${{ borderRadius: 0, height: '100%', width: '100%', objectFit: 'cover' }} />` : null}</div>
      <div className="rt-ln"></div><div className="rt-ln s"></div></div>`;
  }
  function Bubble(p) { return html`<div className="rt-bubble" aria-hidden="true">${trunc(plainTokens(p.text), 96)}</div>`; }
  function MessageThing(p) {
    var vs = p.variants, ids = {}, chs = {}, nm, nc;
    vs.forEach(function (v) { ids[v.messageId || v.id] = 1; chs[v.channel] = 1; });
    nm = Object.keys(ids).length; nc = Object.keys(chs).length;
    return html`<div className="rt-thing"><${MailThumb} variants=${vs} /><p className="rt-cap">${nm} ${nm === 1 ? 'message' : 'messages'}, ${nc} ${nc === 1 ? 'channel' : 'channels'}</p></div>`;
  }
  function campaignWhen(w, c) {
    var last = fin(c.endTick) && c.endTick < 24 * 400 ? Math.floor((c.endTick - 1) / 24) : null, now = w.meta ? Math.floor(w.meta.tick / 24) : null;
    if (last === null) return c.status === 'live' ? 'live now' : '';
    return (c.status === 'completed' || (now !== null && last < now) ? 'ended ' : 'through ') + dayShort(last);
  }
  function CampaignThing(p) {
    var c = p.camp, vs = variantsOf(p.w, c), sms = vs.filter(function (v) { return v.channel === 'sms'; })[0] || vs.filter(function (v) { return v.channel !== 'email'; })[0];
    var chs = c.channels.map(chLabel), when = campaignWhen(p.w, c), who = chs.length ? joinWords(chs.map(function (x, i) { return i ? lcFirst(x) : x; })) : '';
    var thumb = p.mail || !sms ? (vs.length ? html`<${MailThumb} variants=${vs} />` : null) : html`<${Bubble} text=${(sms.fields || {}).sms || (sms.fields || {}).pushBody || (sms.fields || {}).socialText || ''} />`;
    return html`<div className="rt-thing">${thumb}<p className="rt-cap">${who}${when ? ', ' + when : ''}</p></div>`;
  }
  var BAR = ['var(--moss)', 'var(--lake)', 'var(--seq-1)', 'var(--ink-3)', 'var(--line-strong)'];
  function BudgetThing(p) {
    var c = p.camp, total = c.budget.total, by = c.budget.byChannel || {}, chans = Object.keys(by).filter(function (k) { return by[k] > 0; }), top = chans.slice().sort(function (a, b) { return by[b] - by[a]; })[0];
    return html`<div className="rt-thing"><div className="rt-split" role="img" aria-label=${chans.map(function (k) { return chLabel(k) + ' ' + money(by[k]); }).join(', ')}>${chans.map(function (k, i) { return html`<i key=${k} style=${{ flex: by[k], background: BAR[i % BAR.length] }}></i>`; })}</div>
      <p className="rt-cap"><b>${money(total)}</b>${top && chans.length > 1 ? ', most on ' + lcFirst(chLabel(top)) : ''}</p></div>`;
  }
  function WaitThing() { return html`<div className="rt-thing rt-wait" aria-hidden="true"><div className="rt-ln"></div><div className="rt-ln s"></div><p className="rt-cap">In progress</p></div>`; }

  function Thing(p) {
    var st = p.st, w = p.w, m = p.m, c = st.campId ? w.campaigns.byId[st.campId] : null, seg = st.segId ? w.segments.byId[st.segId] : null;
    if (st.kind === 'segment' && seg) return html`<${Swarm} seg=${seg} m=${m} compact=${p.compact} agent=${p.agent} />`;
    if (st.kind === 'message' && c) { var vs = variantsOf(w, c); if (vs.length) return html`<${MessageThing} variants=${vs} />`; }
    if (st.kind === 'campaign' && c) return html`<${CampaignThing} w=${w} camp=${c} mail=${st.mail} />`;
    if (st.kind === 'budget' && c && c.budget && c.budget.total > 0) return html`<${BudgetThing} camp=${c} />`;
    return html`<${WaitThing} />`;
  }
  function Station(p) {
    var st = p.st, g = p.g, style = null, working = st.status === 'working';
    if (g) style = { left: g.left + 'px', width: p.cardW + 'px', top: g.cssTop !== null ? g.cssTop + 'px' : 'auto', bottom: g.cssBottom !== null ? g.cssBottom + 'px' : 'auto' };
    return html`<li className=${cx('rt-stop', working ? 'is-work' : 'is-done', g && 'side-' + g.side)} data-step=${st.stepId} data-kind=${st.kind} style=${style}>
      <p className="rt-who"><span className="rt-dot" aria-hidden="true"></span><${Mark} id=${st.agentId} size=${14} /><span><b>${agentName(st.agentId)}</b> ${st.verb}</span></p>
      <${Thing} st=${st} w=${p.w} m=${p.m} compact=${p.compact} agent=${p.agent} />
    </li>`;
  }

  /* ======================= the fork: the open decision ======================= */
  function impactText(ask) {
    var im = ask.impact || {};
    return fin(im.lo) && fin(im.hi) && (im.lo || im.hi) ? '+' + num(im.lo) + ' to ' + num(im.hi) : '';
  }
  function ForkCard(p) {
    var ask = p.ask, m = p.m;
    try { if (MC.metrics && MC.metrics.askLive && p.world) ask = MC.metrics.askLive(p.world, m, ask); } catch (e) { ask = p.ask; }   // the forecast's number, not a stored guess
    var im = ask.impact || {}, imp = impactText(ask), D = MC.ui && MC.ui.Details, UndoNote = MC.ui && MC.ui.UndoNote;
    var held = (m.plan || EMPTY).filter(function (s) { return s.status === 'blocked'; }).length, more = p.count > 1 ? ' · ' + (p.count - 1) + ' more after this' : '';
    var undoInfo = null;
    try { undoInfo = MC.catalog.askReversibility(p.world, m, ask); } catch (e) { undoInfo = null; }
    return html`<section className=${cx('mr-ask', 'rt-fork', p.className)} data-tour="ask" role="group" aria-labelledby=${p.qid}>
      <h2 id=${p.qid}>${ask.question}</h2>
      <div className="mr-ask-act">${(ask.options || EMPTY).map(function (o) {
        var def = o === ask.default;
        return html`<button key=${o} type="button" className=${cx('mr-ask-btn', def && 'go')} disabled=${p.busy || p.disabled} onClick=${function () { p.onAnswer(ask, o); }}><span>${o}</span>${def && imp ? html`<span className="mr-ask-imp">${imp}<span className="rt-sr"> ${im.metric || 'expected change'}</span></span>` : null}</button>`;
      })}</div>
      <p className="mr-ask-who"><${Mark} id=${ask.agentId} size=${14} /> ${agentName(ask.agentId)} asked${more}</p>
      ${D ? html`<${D} summary="Why this is asked and how to undo it">
        ${ask.why ? html`<p className="rt-why">${ask.why}</p>` : null}
        ${held && ask.blocking !== false ? html`<p className="rt-why">${held} ${held === 1 ? 'step is' : 'steps are'} on hold until you answer. The rest carries on.</p>` : null}
        ${UndoNote && undoInfo ? html`<${UndoNote} info=${undoInfo} />` : null}
      <//>` : null}
      ${p.error ? html`<p className="mr-ask-err" role="alert">${p.error}</p>` : null}
    </section>`;
  }

  /* ======================= the route ======================= */
  function Route(p) {
    var Rc = React(), ref = Rc.useRef(null), W = MC.hooks.useWidth(ref), w = p.world, m = p.m, compact = !!p.compact;
    var mod = RT.model(w, m), xs = Rc.useState(null), measured = xs[0], setMeasured = xs[1];
    var mkey = W + ':' + (compact ? 'c' : 'f') + ':' + mod.stations.map(function (x) { return x.key + x.status; }).join(',') + (mod.ask ? ':ask' : '');
    var ex = measured && measured.key === mkey ? measured : { key: mkey, above: 0, below: 0 };
    var g = W ? RT.layout(mod, W, compact, ex) : null, vertical = g && g.mode === 'v';
    Rc.useLayoutEffect(function () {
      var root = ref.current; if (!root || !g || g.mode !== 'h') return;
      var a = 0, b = 0, cm = compact ? 128 : 178;
      root.querySelectorAll('.rt-stop').forEach(function (el) { var hh = el.offsetHeight; if (el.classList.contains('side-above')) a = Math.max(a, hh); else b = Math.max(b, hh); });
      var na = Math.max(0, Math.ceil(a - cm)), nb = Math.max(0, Math.ceil(b - cm));
      if (na > ex.above + 1 || nb > ex.below + 1) setMeasured({ key: mkey, above: Math.max(ex.above, na), below: Math.max(ex.below, nb) });
    });
    var ask = mod.ask, showCard = !!ask && !compact && !!p.onAnswer, qid = p.qid || 'mr-ask-q';
    var card = showCard ? html`<${ForkCard} ask=${ask} m=${m} world=${w} count=${mod.asks.length} busy=${p.busy} disabled=${p.disabled} error=${p.error} onAnswer=${p.onAnswer} qid=${qid} />` : null;
    var Pace = null, end = html`<div className=${cx('rt-end', mod.over && 'is-over')}><b>${mod.endText}</b>${mod.endSub ? html`<span>${mod.endSub}</span>` : null}</div>`;
    if (!g) return html`<section className=${cx('rt', compact && 'is-compact')} ref=${ref} aria-label="How the agents are getting there"></section>`;
    if (vertical) {
      return html`<section className=${cx('rt rt-v', compact && 'is-compact')} ref=${ref} aria-label="How the agents are getting there" data-stations=${mod.stations.length}>
        ${mod.stations.length ? html`<ol className="rt-stops" aria-label="What the agents have done so far">${mod.stations.map(function (st) { return html`<${Station} key=${st.key} st=${st} w=${w} m=${m} compact=${compact} agent=${p.agent} />`; })}</ol>` : null}
        ${ask ? html`<div className="rt-v-fork"><span className="rt-fnode" aria-hidden="true"></span>
          ${showCard ? card : html`<p className="rt-v-q">${trunc(ask.question, 90)}</p>`}
          <ul className="rt-v-branches" aria-hidden="true">${(ask.options || EMPTY).slice(0, 3).map(function (o, k) { return html`<li key=${o} className=${k === 0 ? 'is-main' : ''}>${trunc(o, 34)}</li>`; })}</ul></div>` : null}
        ${end}
      </section>`;
    }
    var chips = (g.branches || EMPTY).map(function (b) { return html`<span key=${b.k} className=${cx('rt-chip', b.main && 'is-main')} aria-hidden="true" style=${{ left: b.chip.x + 'px', top: b.chip.y + 'px' }}>${trunc(b.label, 30)}</span>`; });
    var el = g.endLabel, endStyle = { right: '8px', top: el.top !== undefined ? el.top + 'px' : 'auto', bottom: el.bottom !== undefined ? el.bottom + 'px' : 'auto' };
    return html`<section className=${cx('rt rt-h', compact && 'is-compact', showCard && 'has-card')} ref=${ref} aria-label="How the agents are getting there" data-stations=${mod.stations.length} style=${{ height: g.H + 'px' }}>
      <svg className="rt-svg" aria-hidden="true" focusable="false" width=${g.W} height=${g.H} viewBox=${'0 0 ' + g.W + ' ' + g.H}>
        ${compact ? null : html`<g className="rt-contours">${g.contours.map(function (d, i) { return html`<path key=${i} d=${d} />`; })}</g>`}
        ${g.ahead ? html`<path className="rt-ahead" d=${g.ahead} />` : null}
        ${(g.branches || EMPTY).map(function (b) { return html`<path key=${b.k} className=${cx('rt-branch', b.main && 'is-main')} d=${b.d} />`; })}
        ${g.stations.map(function (s) { var dy = s.edge - s.y; return Math.abs(dy) > 8 ? html`<line key=${'l' + s.i} className="rt-leader" x1=${s.x} y1=${s.y} x2=${s.x} y2=${s.edge} />` : null; })}
        ${g.done ? html`<path className="rt-done" d=${g.done} />` : null}
        <circle className="rt-start" cx=${g.start.x} cy=${g.start.y} r="5" />
        ${g.stations.map(function (s, i) { return html`<circle key=${'n' + s.i} className=${cx('rt-node', mod.stations[i].status === 'working' && 'is-work')} cx=${s.x} cy=${s.y} r="8" />`; })}
        ${g.fork ? html`<g><circle className="rt-fork-node" cx=${g.fork.x} cy=${g.fork.y} r="13" /><circle className="rt-fork-core" cx=${g.fork.x} cy=${g.fork.y} r="5" /></g>` : null}
        <g className=${cx('rt-pin', mod.over && 'is-over')}><circle cx=${g.end.x} cy=${g.end.y} r="11" /><circle className="rt-pin-core" cx=${g.end.x} cy=${g.end.y} r="4" /></g>
      </svg>
      ${mod.stations.length ? html`<ol className="rt-stops" aria-label="What the agents have done so far">${mod.stations.map(function (st, i) { return html`<${Station} key=${st.key} st=${st} g=${g.stations[i]} cardW=${g.cardW} w=${w} m=${m} compact=${compact} agent=${p.agent} />`; })}</ol>` : null}
      ${chips}
      ${showCard && g.zoneW ? html`<div className="rt-fork-slot" style=${{ width: (g.zoneW - 8) + 'px' }}>${card}</div>` : null}
      ${ask && compact ? html`<p className="rt-fork-tag" style=${{ left: Math.max(8, g.fork.x - 120) + 'px', top: (g.fork.y - 46) + 'px' }}>A decision is open</p>` : null}
      <div className=${cx('rt-end', 'is-abs', mod.over && 'is-over')} style=${endStyle}><b>${mod.endText}</b>${mod.endSub ? html`<span>${mod.endSub}</span>` : null}</div>
    </section>${showCard && !g.zoneW ? html`<div className="rt-fork-flow">${card}</div>` : null}`;
  }

  /* The big progress number, top right of a goal: "57" and "won back so far, 343 to go". */
  function RoutePace(p) {
    var d = RT.pace(p.world, p.m);
    var Fig = p.agent && MC.ui && MC.ui.Fig, n = html`<strong className="rt-pace-n num">${d.text}</strong>`;
    return html`<div className=${cx('rt-pace', p.className)}>${Fig ? html`<${Fig} agent=${p.agent} spec=${{ k: 'goal', id: p.m.id, part: 'value' }}>${n}<//>` : n}<span className="rt-pace-l">${d.label}</span></div>`;
  }

  /* One thin line per goal: moss to where it is, dotted to the end; an orange head when a decision is open. */
  function MiniRoute(p) {
    var d = RT.pace(p.world, p.m), ask = openAsksOf(p.m).length > 0, pct = Math.round(d.pct * 1000) / 10, over = p.m.status === 'done';
    return html`<div className=${cx('rt-mini', ask && 'has-ask', over && 'is-over')} role="img" aria-label=${d.text + ' of ' + fm(p.m, d.target) + (ask ? ', a decision is waiting' : '')}>
      <i className="rt-mini-done" style=${{ width: pct + '%' }}></i><i className="rt-mini-head" style=${{ left: pct + '%' }}></i><i className="rt-mini-end"></i>
    </div>`;
  }

  /* A re-plan drawn on the route before you accept it (lane Q). The same line as the goal's route: thick where it is done, dotted where it is still to come.
     Steps that stay are plain nodes; a step the change adds is a ring with a plus; a step it drops is struck through. What moves (deadline, target,
     status) is listed under the line. Real plan steps only; nothing animates. Props: world, m, added [{title}], dropped [{id, title}], moved [{what, from, to}], status. */
  function RouteDiff(p) {
    var m = p.m, plan = m.plan || EMPTY, done = plan.filter(function (s) { return s.status === 'done' || s.status === 'skipped'; }).length;
    var rest = plan.filter(function (s) { return s.status !== 'done' && s.status !== 'skipped'; }), drop = {};
    (p.dropped || EMPTY).forEach(function (d) { drop[d.id] = 1; });
    var added = p.added || EMPTY, moved = p.moved || EMPTY, o = m.objective || {};
    var label = 'The route after this change: ' + (added.length ? added.length + ' added' : 'none added') + ', ' + ((p.dropped || EMPTY).length ? p.dropped.length + ' dropped' : 'none dropped') + (moved.length ? ', ' + moved.map(function (x) { return x.what; }).join(' and ').toLowerCase() + ' changes' : '') + '.';
    return html`<div className="rtd" role="group" aria-label=${label} data-added=${added.length} data-dropped=${(p.dropped || EMPTY).length}>
      <ol className="rtd-track">
        ${done ? html`<li className="rtd-node is-done"><span className="rtd-dot" aria-hidden="true"></span><span className="rtd-t">${done} ${done === 1 ? 'step' : 'steps'} done</span></li>` : null}
        ${rest.map(function (s) {
          var gone = !!drop[s.id];
          return html`<li key=${s.id} className=${cx('rtd-node', gone ? 'is-drop' : 'is-keep')} data-step=${s.id}><span className="rtd-dot" aria-hidden="true"></span>
            <span className="rtd-t">${gone ? html`<span className="rtd-sr">Dropped: </span>` : null}<s className=${gone ? 'rtd-s' : 'rtd-n'}>${trunc(s.title, 56)}</s></span></li>`;
        })}
        ${added.map(function (a, i) { return html`<li key=${'a' + i} className="rtd-node is-add" data-add=${i}><span className="rtd-dot" aria-hidden="true"></span><span className="rtd-t"><span className="rtd-sr">Added: </span><b>+ ${trunc(a.title, 56)}</b></span></li>`; })}
        <li className="rtd-node rtd-end"><span className="rtd-dot" aria-hidden="true"></span><span className="rtd-t">${(function () { try { return fm(m, o.target) + (o.metric === 'revenue' ? '' : ' ' + (L().metricNoun ? L().metricNoun(o.metric) : '')) + (fin(o.by) ? ' by ' + dayShort(o.by) : ''); } catch (e) { return 'The goal'; } })()}</span></li>
      </ol>
      ${moved.length || p.status ? html`<ul className="rtd-moved" aria-label="What moves">
        ${moved.map(function (x, i) { return html`<li key=${i}><b>${x.what}</b> ${x.from ? html`<s>${x.from}</s> ` : null}${x.to ? html`${x.from ? '→ ' : ''}${x.to}` : null}</li>`; })}
        ${p.status && !moved.length ? html`<li><b>Goal</b> ${p.status}</li>` : null}</ul>` : null}
    </div>`;
  }

  MC.ui.RouteDiff = RouteDiff;
  MC.ui.Route = Route;
  MC.ui.RoutePace = RoutePace;
  MC.ui.MiniRoute = MiniRoute;
  MC.ui.ForkCard = ForkCard;
})();
