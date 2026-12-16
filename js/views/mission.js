/* Marketing Cloud - the Goal page (#missions/<id>) and the Goals list (#missions): MC.views.missions.
   A status view of real work, rendered from the store (world.missions, the campaigns/segments/messages the goal made,
   MC.metrics). Header: the goal, the forecast verdict, one plain sentence of what is happening, one primary action.
   Plan: the goal's real steps by dependency, grouped by agent. Right column: Activity; steering is the goal thread under the route
   (plain past-tense facts). Reasoning options and step detail sit in MC.ui.Details (closed in Simple detail level).
   The id comes from the hash or the shell's missionFocus; with no id the page lists every goal. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};

  var DASH = '–', DOT = '·';
  var EMPTY = [];
  var ROW_H = 64, BLOCK_H = 40, CAP_H = 20, MIN_COL = 150;

  function html() { return MC.html.apply(null, arguments); }
  function R() { return window.React; }
  function fin(x) { return typeof x === 'number' && isFinite(x); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function num(n) { return fin(n) ? (MC.fmt && MC.fmt.num ? MC.fmt.num(Math.round(n)) : String(Math.round(n))) : DASH; }
  function money(n, compact) { return fin(n) ? (MC.fmt && MC.fmt.money ? MC.fmt.money(n, compact && Math.abs(n) >= 10000 ? { compact: true } : undefined) : '$' + Math.round(n)) : DASH; }
  function L() { return MC.lead || {}; }
  function lcFirst(s) { s = String(s || ''); return /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s; }
  function trunc(s, n) { s = String(s || ''); return s.length > n ? MC.util.balanceQuotes(s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…') : s; }
  function agentName(id) { return L().agentName ? L().agentName(id) : (MC.ui && MC.ui.agentName ? MC.ui.agentName(id) : id); }
  function Mark(p) { var C = MC.ui && MC.ui.AgentMark; return C ? html`<${C} id=${p.id} size=${p.size || 14} badge=${p.badge} />` : null; }
  function dayShort(d) { try { return L().dayShort(d); } catch (e) { return 'day ' + d; } }
  function ago(tick, now) {
    var T = MC.time, d, dd;
    if (!T || !T.dayOf || !fin(tick) || !fin(now)) return '';
    dd = T.dayOf(now) - T.dayOf(tick);
    if (dd >= 7) return dd < 14 ? '1 week ago' : Math.floor(dd / 7) + ' weeks ago';
    return T.relative ? T.relative(tick, now) : '';
  }
  function getWorld() { return MC.store && MC.store.getState ? MC.store.getState() : null; }

  /* ======================= selectors over the live world ======================= */
  function campaignOf(w, m) {
    var arts = m.artifacts || EMPTY, i, id = null;
    for (i = 0; i < arts.length; i++) if (arts[i].kind === 'campaign' && w.campaigns.byId[arts[i].id]) { id = arts[i].id; break; }
    if (!id && m.data && m.data.campaignId && w.campaigns.byId[m.data.campaignId]) id = m.data.campaignId;
    return id ? w.campaigns.byId[id] : null;
  }
  function campaignIds(w, m) {
    var out = [];
    (m.artifacts || EMPTY).forEach(function (a) { if (a.kind === 'campaign' && w.campaigns.byId[a.id]) out.push(a.id); });
    if (!out.length && m.data && m.data.campaignId && w.campaigns.byId[m.data.campaignId]) out.push(m.data.campaignId);
    return out;
  }
  function segmentOf(w, m) {
    var arts = m.artifacts || EMPTY, i;
    for (i = 0; i < arts.length; i++) if (arts[i].kind === 'segment' && w.segments.byId[arts[i].id]) return w.segments.byId[arts[i].id];
    return null;
  }
  // One definition per quantity (docs/CONSISTENCY.md section 1): the mission's numbers come from MC.metrics.mission.
  function metricsOf(w, m) {
    try { if (MC.metrics && typeof MC.metrics.mission === 'function') return MC.metrics.mission(w, m.id) || null; } catch (e) { /* use fallback */ }
    return null;
  }
  function pick(o, keys) { for (var i = 0; i < keys.length; i++) if (o && fin(o[keys[i]])) return o[keys[i]]; return null; }
  function totalsFromMetrics(r) {
    if (!r) return null;
    var sent = pick(r, ['sent', 'sends']), rev = pick(r, ['revenue', 'rev']);
    if (sent === null && rev === null) return null;
    return { sent: sent || 0, deliv: pick(r, ['delivered', 'deliv']) || 0, reached: pick(r, ['reached', 'people']), rev: rev || 0, cost: pick(r, ['cost', 'spend', 'spent']) || 0, conv: pick(r, ['orders', 'conv']) || 0 };
  }
  function openAsks(m) { return (m.asks || EMPTY).filter(function (a) { return a.status === 'open'; }); }
  function progressOf(w, m) {
    var r = metricsOf(w, m);
    var fv = r ? (r.forecast && typeof r.forecast === 'object' ? r.forecast.value : r.forecast) : null;
    if (r && fin(fv) && fin(r.value)) {
      var base = null;
      try { base = MC.missions.progressOf(w, m, w.meta.tick); } catch (e) { base = null; }
      return Object.assign({}, base || {}, { value: r.value, target: fin(r.target) ? r.target : m.objective.target, forecast: fv, lo: fin(r.lo) ? r.lo : fv, hi: fin(r.hi) ? r.hi : fv, band: r.band || (base && base.band) || 'early' });
    }
    try { var p = MC.missions.progressOf(w, m, w.meta.tick); if (p) return p; } catch (e) { /* use stored */ }
    return m.progress || { value: 0, target: m.objective.target };
  }
  function workingSteps(m) { return (m.plan || EMPTY).filter(function (s) { return s.status === 'working'; }); }

  /* ---- board layout: columns by dependency depth, rows by agent (first appearance) ---- */
  function layout(m) {
    var plan = m.plan || EMPTY, byId = {}, col = {}, i, pass;
    plan.forEach(function (s) { byId[s.id] = s; });
    for (pass = 0; pass < plan.length + 1; pass++) {
      var changed = false;
      for (i = 0; i < plan.length; i++) {
        var s = plan[i], c = 0;
        (s.needs || EMPTY).forEach(function (n) { if (byId[n]) c = Math.max(c, (col[n] === undefined ? 0 : col[n]) + 1); });
        if (col[s.id] !== c) { col[s.id] = c; changed = true; }
      }
      if (!changed) break;
    }
    var rows = [], rowOf = {}, taken = {};
    plan.forEach(function (s) { if (rowOf[s.agentId] === undefined) { rowOf[s.agentId] = rows.length; rows.push(s.agentId); } });
    var cells = {}, ncols = 1;
    plan.slice().sort(function (a, b) { return col[a.id] - col[b.id]; }).forEach(function (s) {
      var c = col[s.id];
      while (taken[s.agentId + '|' + c]) c++;
      taken[s.agentId + '|' + c] = true;
      cells[s.id] = { col: c, row: rowOf[s.agentId] };
      ncols = Math.max(ncols, c + 1);
    });
    return { rows: rows, cells: cells, ncols: ncols, byId: byId };
  }

  // The real output a finished step hands on: short chip text and a full description.
  function payloadOf(w, m, s) {
    var art = s.artifact, c = campaignOf(w, m), seg, vs;
    if (art && art.kind === 'segment' && w.segments.byId[art.id]) { seg = w.segments.byId[art.id]; return { short: num(seg.count) + ' people', full: seg.name + ': ' + num(seg.count) + ' people' }; }
    if (art && art.kind === 'campaign' && w.campaigns.byId[art.id]) { return { short: 'Campaign draft', full: w.campaigns.byId[art.id].name }; }
    if (s.kind === 'copy' && m.data && m.data.content && m.data.content.summary) return { short: m.data.content.summary, full: m.data.content.summary + (c ? ' for ' + c.name : '') };
    if (c && (s.kind === 'copy' || s.kind === 'rewrite')) {
      vs = MC.catalog.variantsOf(w, c.id);
      var mids = {}, chs = {};
      vs.forEach(function (v) { if (v.messageId) { mids[v.messageId] = 1; chs[v.channel] = 1; } });
      var nm = Object.keys(mids).length, nc = Object.keys(chs).length;
      if (nm) return { short: nm + (nm === 1 ? ' message' : ' messages') + ' \u00b7 ' + nc + (nc === 1 ? ' channel' : ' channels'), full: nm + (nm === 1 ? ' message' : ' messages') + ' \u00b7 ' + nc + (nc === 1 ? ' channel' : ' channels') + ' for ' + c.name };
    }
    if (c && s.kind === 'copy') { vs = MC.catalog.variantsOf(w, c.id); return { short: vs.length + (vs.length === 1 ? ' message' : ' messages'), full: vs.length + ' messages written for ' + c.name }; }
    if (c && (s.kind === 'pacer' || s.kind === 'budget')) return { short: money(c.budget.total) + ' split', full: money(c.budget.total) + ' split across ' + c.channels.length + ' channels' };
    if (s.kind === 'sendtime') return { short: 'Send windows', full: s.note || 'Send windows set' };
    if (s.kind === 'guard') return { short: 'Rested list', full: s.note || 'Over-messaged people rested' };
    if (s.kind === 'goal') return { short: 'Goal and limits', full: s.note || 'Goal confirmed' };
    if (s.kind === 'handoff') return { short: 'For sign-off', full: s.note || 'Ready for your sign-off' };
    return { short: trunc(s.note || s.title, 18), full: s.note || s.title };
  }

  /* ---- forecast verdict beside the goal: "On pace for 312 of 400 (260 to 365) by Dec 15" ---- */
  function fm(m, v) { return L().fmtMetric ? L().fmtMetric(m.objective.metric, v) : num(v); }
  function verdictOf(w, m, pr) {
    var o = m.objective, tone = pr.band || 'early', by = dayShort(o.by);
    if (m.status === 'stopped') return null;
    var mr = metricsOf(w, m);
    if (mr && (mr.band === 'met' || mr.band === 'missed') && mr.text) return { tone: mr.band === 'met' ? 'on' : 'behind', text: mr.text };
    if (m.status === 'done') return { tone: 'on', text: 'Ended at ' + fm(m, pr.value) + ' of ' + fm(m, o.target) };
    if (!pr.hasCampaign && !fin(pr.forecast)) return { tone: 'early', text: 'No forecast yet. It appears once a campaign is planned.' };
    var range = fin(pr.lo) && fin(pr.hi) && fm(m, pr.hi) !== fm(m, pr.lo) ? ' (' + fm(m, pr.lo) + ' to ' + fm(m, pr.hi) + ')' : '';
    var atMost = o.direction === 'atMost', of = ' of ' + fm(m, o.target);
    if (tone === 'early') return { tone: 'early', text: 'Too early to call: plan expects ' + fm(m, pr.forecast) + of + range + ' by ' + by };
    if (atMost) return { tone: tone, text: (tone === 'behind' ? 'Over the limit: heading for ' : 'On pace to stay under ' + fm(m, o.target) + ', ending near ') + fm(m, pr.forecast) + range + ' by ' + by };
    return { tone: tone, text: (tone === 'ahead' ? 'Ahead of pace for ' : tone === 'behind' ? 'Behind pace: ' : 'On pace for ') + fm(m, pr.forecast) + of + range + ' by ' + by };
  }
  function Verdict(p) {
    var v = verdictOf(p.world, p.m, p.progress);
    if (!v) return null;
    return html`<p className=${cx('mr-verdict', 'is-' + v.tone)} data-verdict=${v.tone}><span className="mr-verdict-k">Forecast</span><b>${v.text}</b></p>`;
  }

  /* ---- what an agent weighed: step.decision = {options:[{label, value, note}], chose, why} ---- */
  function optValue(v) { return fin(v) ? (Math.abs(v) < 1 && v !== 0 ? (Math.round(v * 1000) / 10) + '%' : num(v)) : (v === undefined || v === null ? '' : String(v)); }
  function isChosen(d, o) { return d.chose === o.label || d.chose === o.id || (d.chose && o.label && String(d.chose).toLowerCase() === String(o.label).toLowerCase()); }
  function decisionLine(d) {
    var opts = (d.options || EMPTY).map(function (o) { return o.label + (o.value !== undefined && o.value !== null && o.value !== '' ? ' (' + optValue(o.value) + ')' : ''); });
    return (opts.length ? 'Weighed ' + opts.join(', ') + '. ' : '') + (d.chose ? 'Chose ' + d.chose + (d.why ? ': ' + d.why : '.') : (d.why || ''));
  }
  function Decision(p) {
    var d = p.d;
    if (!d || !(d.options || EMPTY).length) return null;
    return html`<div className=${cx('mr-dec', p.compact && 'is-compact')}>
      <ul className="mr-opts" aria-label="Options considered">${d.options.map(function (o, i) {
        var on = isChosen(d, o);
        return html`<li key=${i} className=${cx('mr-opt', on && 'is-chosen')}>
          <span className="mr-opt-l">${o.label}${on ? html`<em className="mr-opt-flag"> chosen</em>` : null}</span>
          ${o.value !== undefined && o.value !== null && o.value !== '' ? html`<span className="mr-opt-v num">${optValue(o.value)}</span>` : null}
          ${o.note ? html`<span className="mr-opt-n">${o.note}</span>` : null}</li>`;
      })}</ul>
    </div>`;
  }
  var STATUS_WORD = { done: 'Done', working: 'Working', blocked: 'Needs your decision', skipped: 'Skipped', queued: 'Queued' };
  // Why this choice: the chosen option and the reason in a sentence; the options weighed and the full step detail behind Details.
  function StepWhy(p) {
    var s = p.step, D = MC.ui && MC.ui.Details, d = s && s.decision, w = p.world, m = p.m, needs;
    if (!s) return null;
    needs = (s.needs || EMPTY).map(function (n) { var x = (m.plan || EMPTY).filter(function (y) { return y.id === n; })[0]; return x ? x.title : n; });
    return html`<section className="mr-why" aria-label="Why this choice">
      <h2 className="mr-h">Why this choice <span className="mr-why-step">${DOT} ${s.title}</span></h2>
      <p className="mr-why-by"><${Mark} id=${s.agentId} size=${13} /> ${agentName(s.agentId)}</p>
      ${d && d.chose ? html`<p className="mr-why-t"><b>${d.chose}</b>${d.why ? ': ' + d.why : ''}</p>` : (d && d.why ? html`<p className="mr-why-t">${d.why}</p>` : null)}
      ${D && d && (d.options || EMPTY).length ? html`<${D} summary="Options considered"><${Decision} d=${d} /><//>` : null}
      ${D ? html`<${D} summary="Step detail"><dl className="mr-sd">
        <div><dt>Step</dt><dd>${s.title}</dd></div>
        <div><dt>Agent</dt><dd>${agentName(s.agentId)}</dd></div>
        <div><dt>Status</dt><dd>${STATUS_WORD[s.status] || s.status}</dd></div>
        ${needs.length ? html`<div><dt>Needs</dt><dd>${needs.join(', ')}</dd></div>` : null}
        ${s.held ? html`<div><dt>Paused</dt><dd>You paused this step. It starts again when you resume it.</dd></div>` : null}
        ${s.note ? html`<div><dt>Result</dt><dd>${s.note}</dd></div>` : null}
        ${s.artifact ? html`<div><dt>Output</dt><dd>${payloadOf(w, m, s).full}</dd></div>` : null}
      </dl><//>` : null}
      ${(s.held || s.status === 'queued' || s.status === 'blocked') && m.status !== 'done' && m.status !== 'stopped' ? html`<p><button type="button" className="mr-hold k-link" id="mr-hold-step" onClick=${function () {
        var r = MC.store.dispatch({ type: 'mission/holdStep', payload: { id: m.id, stepId: s.id, held: !s.held } });
        if (r && r.ok && MC.uiStore) MC.uiStore.addToast({ text: (s.held ? 'Resumed' : 'Paused') + ' “' + s.title + '”.', tone: 'good', actions: r.undo && r.undo.length && MC.commands && MC.commands.undo ? [{ label: 'Undo', kind: 'run', run: function () { return MC.commands.undo(r.undo, { toast: MC.uiStore.addToast }); } }] : [] });
      }}>${s.held ? 'Resume this step' : 'Pause this step'}</button></p>` : null}
    </section>`;
  }

  /* ---- beats that carry structure: steering diffs and two agents disagreeing ---- */
  function diffOf(b) { return Array.isArray(b.diff) ? b.diff.filter(function (x) { return x && (x.what || x.from || x.to); }) : EMPTY; }
  function DiffList(p) {
    var d = p.diff;
    if (!d.length) return null;
    return html`<div className="mr-diff"><p className="mr-diff-h">What changed</p>
      <ul>${d.map(function (x, i) {
        return html`<li key=${i}><span className="mr-diff-w">${x.what}</span>${x.from !== undefined && x.from !== null && x.from !== '' ? html`<s className="mr-diff-f">${String(x.from)}</s>` : null}
          ${x.to !== undefined && x.to !== null && x.to !== '' ? html`<span className="mr-diff-t" aria-label=${'now ' + x.to}><span aria-hidden="true">now </span>${String(x.to)}</span>` : html`<span className="mr-diff-t">removed</span>`}</li>`;
      })}</ul></div>`;
  }
  function sidesOf(b) {
    var raw = b.positions || b.sides || b.agents || b.views || (b.a && b.b ? [b.a, b.b] : null) || EMPTY;
    return raw.map(function (x) { return { agentId: x.agentId || x.agent || x.id, text: x.text || x.position || x.says || x.stance || x.say || '' }; }).filter(function (x) { return x.agentId; });
  }
  function Disagree(p) {
    var b = p.b, sides = sidesOf(b), res = b.resolution || b.resolved || b.outcome || '';
    if (!sides.length) return null;
    return html`<div className="mr-dis" role="group" aria-label="Two agents disagreed">
      <p className="mr-diff-h">They disagreed</p>
      <div className="mr-dis-sides">${sides.slice(0, 2).map(function (x, i) {
        return html`<div key=${i} className="mr-dis-side"><p className="mr-dis-who"><${Mark} id=${x.agentId} size=${13} />${agentName(x.agentId)}</p><p>${x.text}</p></div>`;
      })}</div>
      ${res ? html`<p className="mr-dis-res"><b>Resolved:</b> ${typeof res === 'string' ? res : (res.text || res.summary || '')}</p>` : null}
    </div>`;
  }

  /* ---- the one live sentence under the goal ---- */
  var NOUN = { reactivations: 'win-back', revenue: 'campaign', orders: 'campaign', signups: 'sign-up push', unsubs: 'list-protection plan' };
  function statusSentence(w, m, tot, seg, camp) {
    var au0 = seg && MC.metrics && MC.metrics.audience ? MC.metrics.audience(w, seg.id, { channel: 'any' }) : null;
    var out = [], size = au0 ? au0.size : seg ? seg.count : (m.data && m.data.audience && fin(m.data.audience.size) ? m.data.audience.size : null);
    var noun = NOUN[m.objective.metric] || 'campaign', asks = openAsks(m), work = workingSteps(m);
    function B(v) { return { b: v }; }
    function CR(v) { return { b: v, fig: { k: 'rev', part: 'goal', id: m.id } }; }   // Round 7: credited since the start, tap for how it was counted
    if (m.status === 'stopped') return ['Stopped. Everything made so far is kept.'];
    if (m.status === 'done') return ['Finished. ', CR(money(tot.rev)), ' credited to its campaigns against ', B(money(tot.cost)), ' spent.'];
    if (camp) {
      if (size !== null) out.push(B(num(size)), ' people are in the ' + noun + '. ');
      if (tot.sent > 0) {
        out.push(B(num(tot.sent)), ' messages are out; ', CR(money(tot.rev)), ' credited to its campaigns so far, against ', B(money(tot.cost)), ' spent.');
      } else out.push(camp.status === 'draft' ? 'The campaign is drafted and needs your sign-off.' : 'Nothing has sent yet.');
    } else if (size !== null) {
      out.push(B(num(size)), ' people found so far. ');
      if (work[0]) out.push(agentName(work[0].agentId) + ' is ' + lcFirst(work[0].title) + '.');
    } else if (work[0]) out.push(agentName(work[0].agentId) + ' is ' + lcFirst(work[0].title) + '.');
    else out.push('The plan is being made.');
    if (asks.length) out.push(' One decision needs you.');
    return out;
  }

  // Campaign, audience and message this mission made, each a link into its own screen.
  function MissionLinks(p) {
    var w = p.world, m = p.m, X = MC.xref, Lk = MC.ui && MC.ui.Xlink;
    if (!X || !Lk) return null;
    var cids = X.campaignIds(w, m), sids = X.segmentIds(w, m), mids = [];
    cids.forEach(function (cid) { X.messagesOfCampaign(w, cid).forEach(function (x) { if (!mids.some(function (y) { return y.id === x.id; })) mids.push(x); }); });
    var parts = [];
    function add(lab, kind, items, nameOf) {
      if (!items.length) return;
      parts.push(html`<span key=${lab} className="mr-links-p"><span className="mr-links-k">${lab}</span> ${items.slice(0, 3).map(function (x, i) { return html`<span key=${kind + (x.id || x)}>${i ? ', ' : ''}<${Lk} kind=${kind} id=${x.id || x}>${nameOf(x)}<//></span>`; })}</span>`);
    }
    add(cids.length === 1 ? 'Campaign' : 'Campaigns', 'campaign', cids, function (id) { return w.campaigns.byId[id].name; });
    add(sids.length === 1 ? 'Audience' : 'Audiences', 'segment', sids, function (id) { return w.segments.byId[id].name; });
    add(mids.length === 1 ? 'Message' : 'Messages', 'message', mids, function (x) { return trunc(x.name, 44); });
    if (!parts.length) return null;
    return html`<p className="mr-links" aria-label="What this goal made">${parts}</p>`;
  }

  /* ======================= small hooks ======================= */
  function useStoreTick() {
    // re-render on every store change; read the world directly inside render
    return MC.hooks.useSelect(function () { return MC.store.version(); });
  }
  function Live(p) { return html`<b className=${cx('mr-live', p.className)}>${p.text}</b>`; }
  function hashId() {
    var m = /^#?\/?missions\/([^/?]+)/.exec(window.location.hash || '');
    return m ? decodeURIComponent(m[1]) : null;
  }

  function Meta(p) {
    var w = p.world, m = p.m, o = m.objective, pr = p.progress, left = o.by - MC.time.dayOf(w.meta.tick);
    var cons = (o.constraints || EMPTY).map(function (c) { return L().constraintLabel ? L().constraintLabel(c) : c.kind; });
    var noun = L().metricNoun ? L().metricNoun(o.metric) : o.metric;
    return html`<dl className="mr-meta">
      <div><dt>Deadline</dt><dd>${dayShort(o.by)}<span> ${DOT} ${left > 0 ? left + (left === 1 ? ' day left' : ' days left') : left === 0 ? 'last day' : 'past'}</span></dd></div>
      <div><dt>Limits</dt><dd>${cons.length ? cons.join(', ') : 'None set'}</dd></div>
      <div><dt>Target</dt><dd>${L().fmtMetric ? L().fmtMetric(o.metric, o.target) : num(o.target)} ${noun}<span> ${DOT} ${L().fmtMetric ? L().fmtMetric(o.metric, pr.value) : num(pr.value)} so far</span></dd></div>
    </dl>`;
  }

  function Block(p) {
    var s = p.step, pos = p.pos, st = s.status;
    var label = st === 'done' ? 'done' : st === 'working' ? 'working' : st === 'blocked' ? 'needs your decision' : st === 'skipped' ? 'skipped' : 'queued';
    var dec = s.decision && (s.decision.options || s.decision.why) ? s.decision : null;
    function pickMe(e) { if (p.onSelect) p.onSelect(s.id, e && e.type !== 'focus'); }   /* P8-G: a click or Enter is a deliberate pick (it goes in the address); plain focus only moves the panel */
    return html`<div className=${cx('mr-blk', 's-' + st, dec && 'has-why', p.selected && 'is-picked')} role="listitem" title=${dec ? decisionLine(dec) : (s.note || s.title)}
        aria-label=${agentName(s.agentId) + ': ' + s.title + ', ' + label + (dec ? '. Weighed ' + (dec.options || EMPTY).length + ' options' + (dec.chose ? ', chose ' + dec.chose : '') : '')}
        tabIndex="0" aria-current=${p.selected ? 'true' : undefined} data-step=${s.id} onClick=${pickMe} onFocus=${pickMe}
        onKeyDown=${function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickMe(e); } }}
        style=${{ left: pos.x + 'px', top: pos.y + 'px', width: pos.w + 'px', height: BLOCK_H + 'px' }}>
      <span className="mr-blk-t">${s.title}</span>
      ${dec && dec.chose ? html`<span className="mr-blk-c">${trunc(dec.chose, 28)}</span>` : null}
      <span className="mr-sr">${label}</span>
    </div>`;
  }

  function stepLine(m, aid) {
    var mine = (m.plan || EMPTY).filter(function (s) { return s.agentId === aid; });
    var cur = mine.filter(function (s) { return s.status === 'working'; })[0], bl = mine.filter(function (s) { return s.status === 'blocked'; })[0];
    var q = mine.filter(function (s) { return s.status === 'queued'; })[0];
    var allDone = mine.every(function (s) { return s.status === 'done' || s.status === 'skipped'; });
    var last = mine.filter(function (s) { return s.status === 'done'; }).pop();
    if (cur) return { state: 'work', word: 'Working', title: cur.title };
    if (bl) return { state: 'wait', word: 'Needs your decision', title: bl.title };
    if (allDone) return { state: 'ok', word: 'Done', title: m.phase === 'monitoring' && aid === 'analyst' ? 'Tracking results daily' : last ? last.title : 'Nothing left to do' };
    return { state: 'idle', word: 'Queued', title: q ? q.title : 'Idle' };
  }
  function AgentRows(p) {
    var m = p.m;
    return html`<ul className="mr-rows" aria-label="Agents and their current step">${p.lay.rows.map(function (aid) {
      var ln = stepLine(m, aid), mine = (m.plan || EMPTY).filter(function (s) { return s.agentId === aid; });
      var done = mine.filter(function (s) { return s.status === 'done'; }).length;
      return html`<li key=${aid} className=${cx('mr-row', 'is-' + ln.state)}>
        <span className="mr-row-h"><span className="mr-led" aria-hidden="true"></span><span className="mr-nm"><${Mark} id=${aid} size=${14} />${agentName(aid)}</span>
          <span className="mr-row-w">${ln.word}</span></span>
        <span className="mr-row-t">${ln.title}${(function () { var ds = mine.filter(function (x) { return x.decision && x.decision.options; }).pop(); return ds && p.onSelect ? html` <button type="button" className="mr-row-why" onClick=${function () { p.onSelect(ds.id); }}>Why this choice</button>` : null; })()}</span>
        <span className="mr-row-n">${done} of ${mine.length} ${mine.length === 1 ? 'step' : 'steps'} done</span>
      </li>`;
    })}</ul>`;
  }

  function Board(p) {
    var React = R(), m = p.m, w = p.world, lay = p.lay, ref = React.useRef(null);
    var avail = MC.hooks.useWidth(ref);
    var narrow = avail > 0 && avail < 600;
    var colW = Math.max(MIN_COL, lay.ncols ? avail / lay.ncols : MIN_COL);
    var gap = clamp(colW * 0.12, 18, 30), blockW = colW - gap, stageW = colW * lay.ncols;
    var H = lay.rows.length * ROW_H, tick = w.meta.tick;
    function pos(s) { var c = lay.cells[s.id]; return { x: c.col * colW, y: c.row * ROW_H + CAP_H, w: blockW }; }
    var wires = [];
    (m.plan || EMPTY).forEach(function (s) {
      (s.needs || EMPTY).forEach(function (nid) {
        var src = lay.byId[nid];
        if (!src || !lay.cells[nid] || !lay.cells[s.id]) return;
        var a = pos(src), b = pos(s), x1 = a.x + a.w, y1 = a.y + BLOCK_H / 2, x2 = b.x, y2 = b.y + BLOCK_H / 2;
        var xm = x2 - Math.min(14, gap / 2), r = 6, sg = y2 >= y1 ? 1 : -1, d;
        if (xm < x1 + r) xm = x1 + r;
        if (Math.abs(y2 - y1) < 2 * r) d = 'M' + x1 + ' ' + y1 + 'H' + x2;
        else d = 'M' + x1 + ' ' + y1 + 'H' + (xm - r) + 'Q' + xm + ' ' + y1 + ' ' + xm + ' ' + (y1 + sg * r) + 'V' + (y2 - sg * r) + 'Q' + xm + ' ' + y2 + ' ' + (xm + r) + ' ' + y2 + 'H' + x2;
        var active = src.status === 'done' && s.status !== 'done' && s.status !== 'skipped';
        var passed = src.status === 'done' && !active;
        wires.push({ k: nid + '>' + s.id, d: d, active: active, passed: passed });
      });
    });
    return html`<div className="mr-scroll" data-tour="lanes" ref=${ref} role="region" aria-label="Plan by agent" tabIndex="0">
      ${narrow ? html`<${AgentRows} m=${m} lay=${lay} onSelect=${p.onSelect} />` : html`<div className="mr-lanes" style=${{ width: stageW + 'px', minWidth: '100%' }}>
        ${lay.rows.map(function (aid, ri) {
          var ln = stepLine(m, aid);
          return html`<div key=${aid} className=${cx('mr-lane', 'is-' + ln.state)} style=${{ height: ROW_H + 'px' }}>
            <span className="mr-cap"><span className="mr-led" aria-hidden="true"></span><span className="mr-nm"><${Mark} id=${aid} size=${14} />${agentName(aid)}</span></span>
          </div>`;
        })}
        <svg className="mr-wires" aria-hidden="true" width=${stageW} height=${H}>
          ${wires.map(function (x) { return html`<path key=${x.k} d=${x.d} className=${cx(x.active && 'is-active', x.passed && 'is-passed')} />`; })}
        </svg>
        <div className="mr-stage" role="list" aria-label="Steps" style=${{ left: 0, width: stageW + 'px', height: H + 'px' }}>
          ${(m.plan || EMPTY).map(function (s) { return lay.cells[s.id] ? html`<${Block} key=${s.id} step=${s} pos=${pos(s)} tick=${tick} selected=${p.selId === s.id} onSelect=${p.onSelect} />` : null; })}
        </div>
      </div>`}
    </div>`;
  }

  // Reversible or not, before the answer (MC.catalog.askReversibility; table in docs/AGENTIC.md).
  function askUndoInfo(m, ask) {
    try { return MC.catalog.askReversibility(MC.store.getState(), m, ask); } catch (e) { return null; }
  }
  /* ---- artifact panels ---- */
  function Panel(p) {
        return html`<article className=${cx('mr-art', !p.ready && 'is-wait')} aria-label=${p.title}>
      <header><h3>${p.title}</h3><span className="by"><${Mark} id=${p.agent} size=${12} />${agentName(p.agent)}</span></header>
      ${p.ready ? html`<div className="mr-art-body">${p.children}</div>` : html`<p className="mr-art-ph">${p.working ? agentName(p.agent) + ' is working on it.' : 'Not made yet'}</p>`}
    </article>`;
  }
  function SegmentPanel(p) {
    var seg = p.seg, aud = p.m.data && p.m.data.audience, au = seg && MC.metrics && MC.metrics.audience ? MC.metrics.audience(MC.store.getState(), seg.id, { channel: (aud && aud.primary) || 'email' }) : null;
    var count = au ? au.size : (seg ? seg.count : 0), dots = clamp(Math.round(count), 0, 200), per = count > dots ? count / dots : 1;
    var share = au ? au.share : 1;   /* round 5: size and reachable come from MC.metrics.audience, the one definition */
    var lit = Math.round(dots * share), items = [];
    for (var i = 0; i < dots; i++) items.push(html`<i key=${i} className=${i < lit ? '' : 'out'}></i>`);
    return html`<div className="mr-seg-n"><${Live} value=${count} text=${num(count)} /><span>${seg ? lcFirst(seg.name) : ''}</span></div>
      <div className="mr-dots" aria-hidden="true">${items}</div>
      ${seg && MC.ui.Xlink ? html`<p className="mr-art-note"><${MC.ui.Xlink} kind="segment" id=${seg.id}>Open this audience<//></p>` : null}
      <p className="mr-art-note">${per > 1 ? '1 dot is about ' + Math.round(per) + ' people. ' : ''}${share < 1 ? num(au ? au.reachable : 0) + ' of ' + num(count) + ' can be reached by ' + ((aud && aud.primary) || 'email') + '; the hollow dots can’t.' : 'Everyone here can be reached.'}</p>`;
  }
  function vtext(v) { var f = v.fields || {}; return f.subject || f.pushTitle || f.socialHeadline || f.sms || f.pushBody || f.socialText || f.body || ''; }
  function EmailPanel(p) {
    var Scene = MC.ui && MC.ui.Scene, vs = p.variants, v = vs.filter(function (x) { return x.channel === 'email'; })[0] || vs[0], f = v.fields || {};
    var isText = v.channel !== 'email';
    return html`<div className="mr-mail">
      <p className="mr-msg-prev">Preview for a sample person, Sam</p>
      ${isText ? html`<div className="mr-sms">${plainTokens(vtext(v))}</div>` : html`
        <div className="mr-m-bar">${p.brand}</div>
        ${Scene && f.imageId ? html`<${Scene} imageId=${f.imageId} style=${{ borderRadius: 0, height: 50, width: '100%', objectFit: 'cover' }} />` : null}
        <p className="mr-m-h">${plainTokens(f.headline || f.subject)}</p>
        <p className="mr-m-b">${trunc(plainTokens(f.body), 110)}</p>
        ${f.cta ? html`<span className="mr-m-cta">${f.cta}</span>` : null}`}
    </div>
    <ul className="mr-subs">${vs.slice(0, 4).map(function (x) {
      return html`<li key=${x.id} className=${x.status === 'live' ? 'is-live' : ''}><b>${x.name}</b><em>${x.channel === 'sms' ? 'SMS' : x.channel}</em><span>${trunc(plainTokens(vtext(x)), 46)}</span></li>`;
    })}</ul>`;
  }
  function journeyOrder(steps) {
    var byId = {}, out = [], seen = {}, q;
    steps.forEach(function (s) { byId[s.id] = s; });
    q = steps.filter(function (s) { return s.type === 'entry'; }).map(function (s) { return s.id; });
    while (q.length && out.length < 14) {
      var id = q.shift(), s = byId[id];
      if (!s || seen[id]) continue;
      seen[id] = 1; out.push(s);
      [s.next, s.yes, s.no].forEach(function (n) { if (n && !seen[n]) q.push(n); });
    }
    return out;
  }
  // Previews fill merge tokens with a sample person's values (Sam), never the raw token name.
  var SAMPLE = { first_name: 'Sam', product: 'the Ridgeline Jacket', offer: '15% off', link: 'fernway.example/shop' };
  function plainTokens(t) { return String(t || '').replace(/\{(\w+)(?:\|([^}]*))?\}/g, function (x, n, fb) { return SAMPLE[n] || fb || n.replace(/_/g, ' '); }); }
  // The message a send step delivers: the campaign's live message on that channel and the words its channel version carries.
  function stepMessage(w, c, ch) {
    var K = MC.content, X = MC.xref, out = null;
    if (!K || !X) return null;
    X.messagesOfCampaign(w, c.id).forEach(function (x) { if (!out && x.channels.indexOf(ch) >= 0) out = x; });
    if (!out) return null;
    var r = K.render(w, out.id, ch, {}), f = (r && r.fields) || {};
    var t = ch === 'email' ? (f.headline || f.subject) : ch === 'sms' ? f.sms : ch === 'push' ? ((f.pushTitle || '') + ' ' + (f.pushBody || '')) : (f.socialHeadline || f.socialText);
    return { id: out.id, name: out.name, text: trunc(plainTokens(t), 52) };
  }
  function JourneyPanel(p) {
    var c = p.camp, w = p.world;
    var steps = journeyOrder(c.journey && c.journey.steps || EMPTY).filter(function (s) { return s.type !== 'send' || !s.channel || c.channels.indexOf(s.channel) >= 0; });
    return html`<ol className="mr-jr">${steps.map(function (s) {
      var sub = s.type === 'send' ? (MC.CH && MC.CH.LABEL ? MC.CH.LABEL[s.channel] || s.channel : s.channel) : s.type === 'wait' ? (function (d) { return d + (d === 1 ? ' day' : ' days'); })(Math.round(s.waitH / 24 * 10) / 10) : s.type === 'decide' ? 'Branches yes or no' : '';
      var msg = s.type === 'send' && w ? stepMessage(w, c, s.channel) : null;
      return html`<li key=${s.id}><b>${s.label}</b>${sub ? html`<span>${sub}</span>` : null}
        ${msg ? html`<span className="mr-jr-msg"><${MC.ui.Xlink} kind="message" id=${msg.id}>${msg.name}<//>${msg.text ? html` ${DOT} “${msg.text}”` : null}</span>` : null}</li>`;
    })}</ol>`;
  }
  function BudgetPanel(p) {
    var c = p.camp, st = p.stats, chans = c.channels.filter(function (ch) { return (c.budget.byChannel[ch] || 0) > 0; });
    var total = c.budget.total, cols = ['var(--mc-moss)', 'var(--mc-lake)', 'var(--mc-signal)', 'var(--mc-ink)', 'var(--mc-ghost)'];
    return html`<div className="mr-bud-t"><b>${money(total)}</b><span>${num(Object.keys(c.budget.byChannel).length)} channels</span></div>
      <div className="mr-bbar" aria-hidden="true">${chans.map(function (ch, i) { return html`<i key=${ch} style=${{ width: (total > 0 ? (c.budget.byChannel[ch] / total) * 100 : 0) + '%', background: cols[i % cols.length] }}></i>`; })}</div>
      <ul className="mr-bl">${chans.map(function (ch, i) {
        var spent = st && st.spentByCh ? st.spentByCh[ch] : 0;
        return html`<li key=${ch}><i style=${{ background: cols[i % cols.length] }}></i>${(MC.CH && MC.CH.LABEL && MC.CH.LABEL[ch]) || ch}<span>${money(c.budget.byChannel[ch])}${spent > 0 ? html`<small> ${DOT} ${money(spent)} spent</small>` : null}</span></li>`;
      })}</ul>`;
  }
  var MSG_CH = ['email', 'sms', 'push', 'social', 'web'];
  function MessagePanel(p) {
    var K = MC.content, w = p.world, id = p.messageId, m = K && K.message(w, id);
    if (!m) return null;
    var Scene = MC.ui && MC.ui.Scene, blocks = K.blockIdsOf(m).map(function (b) { return K.block(w, b); }).filter(Boolean);
    return html`<div className="mr-msg-art">
      <p className="mr-msg-name">${m.name}</p>
      <p className="mr-msg-prev">Preview for a sample person, Sam</p>
      <ul className="mr-msg-blocks">${blocks.filter(function (b) { return b.kind !== 'image' && b.kind !== 'product'; }).slice(0, 5).map(function (b) {
        return html`<li key=${b.id}><em>${K.KIND_LABEL[b.kind] || b.kind}</em><span>${trunc(plainTokens(K.textOf(b)), 54)}</span></li>`;
      })}</ul>
      <div className="mr-msg-vers" aria-label="Channel versions">${MSG_CH.map(function (ch) {
        if (p.channels && p.channels.indexOf(ch) < 0) return null;
        var r = K.render(w, id, ch, {}), f = r.fields || {}, t;
        if (r.error) return null;
        t = ch === 'email' ? (f.headline || f.subject) : ch === 'sms' ? f.sms : ch === 'push' ? (f.pushTitle + ' ' + f.pushBody) : f.socialHeadline;
        return html`<div key=${ch} className=${'mr-ver mr-ver-' + ch}><b>${(MC.CH && MC.CH.LABEL && MC.CH.LABEL[ch]) || ch}</b>
          ${Scene && f.imageId && (ch === 'email' || ch === 'web') ? html`<${Scene} imageId=${f.imageId} style=${{ borderRadius: 0, height: 22, width: '100%', objectFit: 'cover' }} />` : null}
          <span>${trunc(plainTokens(t), 60)}</span></div>`;
      })}</div>
      <a className="mr-msg-open" href=${'#content'} onClick=${function () { try { MC.uiStore.setFocus('content', { messageId: id, variantId: null, tab: 'compose' }); } catch (e) { /* link still works */ } }}>Open in Content</a>
    </div>`;
  }
  function Artifacts(p) {
    var w = p.world, m = p.m, camp = p.camp, seg = p.seg, work = workingSteps(m);
    function busy(kinds) { return work.some(function (s) { return kinds.indexOf(s.kind) >= 0; }); }
    var vs = camp ? MC.catalog.variantsOf(w, camp.id) : EMPTY;
    var msgId = null;
    vs.forEach(function (v) { if (!msgId && v.messageId && v.status !== 'retired') msgId = v.messageId; });
    var st = null;
    if (camp) { try { st = MC.select.campaignStats(w, camp.id); } catch (e) { st = null; } }
    var brand = w.meta && w.meta.tenant ? w.meta.tenant : 'Fernway Outfitters';
    return html`<div className="mr-arts">
      <${Panel} title="Audience" agent="scout" ready=${!!seg} working=${busy(['audience', 'widen'])}>${seg ? html`<${SegmentPanel} seg=${seg} m=${m} />` : null}<//>
      <${Panel} title=${msgId ? "Message" : "Email"} agent="copy" ready=${vs.length > 0} working=${busy(['copy', 'rewrite'])}>${vs.length ? (msgId && MC.content && MC.content.message ? html`<${MessagePanel} world=${w} messageId=${msgId} channels=${camp ? camp.channels : null} />` : html`<${EmailPanel} variants=${vs} brand=${brand} />`) : null}<//>
      <${Panel} title="Journey" agent="planner" ready=${!!camp} working=${busy(['campaign', 'extend', 'offer', 'channel'])}>${camp ? html`<${JourneyPanel} camp=${camp} world=${w} />` : null}<//>
      <${Panel} title="Budget" agent="pacer" ready=${!!camp && camp.budget.total > 0} working=${busy(['pacer', 'budget'])}>${camp ? html`<${BudgetPanel} camp=${camp} stats=${st} />` : null}<//>
    </div>`;
  }

  function Counters(p) {
    var t = p.tot, camp = p.camp, live = t.sent > 0, chs = camp ? camp.channels.length : 0;
    return html`<div className=${cx('mr-ctrs', live && 'is-live')} role="group" aria-label="Live results">
      <div className="mr-ctr"><span className="k">Reached</span><${Live} value=${Math.round(fin(t.reached) ? t.reached : t.deliv)} text=${num(fin(t.reached) ? t.reached : t.deliv)} /><small>${live ? (fin(t.reached) ? 'people delivered to' : 'delivered so far') : 'not sent yet'}</small></div>
      <div className="mr-ctr"><span className="k">Sent</span><${Live} value=${Math.round(t.sent)} text=${num(t.sent)} /><small>${chs ? 'across ' + chs + (chs === 1 ? ' channel' : ' channels') : 'no campaign yet'}</small></div>
      <div className="mr-ctr is-rev"><span className="k">Revenue</span><${Live} value=${Math.round(t.rev)} text=${money(t.rev)} /><small>${t.cost > 0 ? 'against ' + money(t.cost) + ' spent' : 'nothing spent yet'}</small></div>
    </div>`;
  }

  /* ======================= right column: Activity (steering is the goal's thread, under the route) ======================= */
  function ActivityItem(p) {
    var f = p.fact, G = MC.goalUi, D = MC.ui && MC.ui.Details, diff = f.diff ? diffOf(f) : EMPTY;
    var dis = f.kind === 'disagree' && sidesOf(f.beat).length;
    return html`<${G.FactRow} fact=${f} now=${p.now}>
      ${diff.length ? html`<${DiffList} diff=${diff} />` : null}
      ${dis && D ? html`<${D} summary="What each agent said"><${Disagree} b=${f.beat} /><//>` : null}
    <//>`;
  }
  function Activity(p) {
    var G = MC.goalUi, D = MC.ui && MC.ui.Details;
    if (!G) return null;
    var all = G.factsOf(p.m).sort(function (a, b) { return b.tick - a.tick; }), top = all.slice(0, 8), rest = all.slice(8);
    return html`<section className="mr-activity" aria-labelledby="mr-act-h">
      <h2 id="mr-act-h" className="mr-h">Activity</h2>
      ${all.length ? html`<ul className="act-list">${top.map(function (f) { return html`<${ActivityItem} key=${f.key} fact=${f} now=${p.now} />`; })}</ul>`
        : html`<p className="mr-quiet">Nothing has happened yet.</p>`}
      ${rest.length && D ? html`<${D} summary=${'Earlier activity (' + rest.length + ')'}><ul className="act-list">${rest.map(function (f) { return html`<${ActivityItem} key=${f.key} fact=${f} now=${p.now} />`; })}</ul><//>` : null}
    </section>`;
  }

  /* ======================= P7B-W1: goals with depth (plan editing, milestones, links, tests, history, post-mortem) ======================= */
  function dispatchA(type, payload) { try { return MC.store.dispatch({ type: type, payload: payload }); } catch (e) { return { ok: false, error: String(e.message || e) }; } }
  function toast(text) { try { MC.uiStore.addToast({ text: text, tone: 'good' }); } catch (e) { /* shell not ready */ } }
  function Msg(p) { return p.text ? html`<p className="dec-err mr-err" role="alert">${p.text}</p>` : null; }
  function Sq(p) { return html`<button type="button" className=${cx('mr-sq', p.className)} id=${p.id} aria-label=${p.label} disabled=${p.disabled} onClick=${p.onClick}>${p.children}</button>`; }
  var KIND_WORDS = { audience: 'Find an audience', campaign: 'Draft a campaign', copy: 'Write messages', guard: 'Rest over-messaged people', sendtime: 'Choose send times', pacer: 'Split the budget', extend: 'Extend the campaign', widen: 'Widen the audience', rewrite: 'Rewrite messages', offer: 'Check the offer', channel: 'Change channels', budget: 'Fit the budget' };
  function ownerOptions(cur) {
    var roles = MC.team && MC.team.roles ? MC.team.roles() : [], seen = {}, out = [];
    roles.forEach(function (r) { out.push({ id: r.agents[0], label: r.title }); seen[r.agents[0]] = 1; });
    if (cur && !seen[cur]) out.push({ id: cur, label: agentName(cur) });
    return out;
  }

  function PlanEditor(p) {
    var React = R(), m = p.m, w = p.world, st = React.useState(null), pend = st[0], setPend = st[1], es = React.useState(null), err = es[0], setErr = es[1];
    var ns = React.useState({ kind: 'copy', title: '', after: '' }), nw = ns[0], setNw = ns[1];
    var over = m.status === 'done' || m.status === 'stopped', plan = m.plan || EMPTY;
    function ask(edit) {
      var pv = MC.missions.previewPlanEdit(w, m.id, edit);
      if (!pv.ok) { setPend(null); setErr(pv.error); return; }
      setErr(null); setPend({ edit: edit, text: pv.text, diff: pv.diff });
    }
    function apply() {
      var r = MC.missions.planEdit(m.id, pend.edit);
      if (r && r.ok) { toast('Plan updated. The Planner re-checked it.'); setPend(null); setErr(null); } else setErr((r && r.error) || 'That did not go through.');
    }
    var anyEdit = function (s) { return s.status === 'queued' || s.status === 'blocked'; };
    return html`<div className="mr-pe" id="mr-plan-editor">
      <p className="mr-dp-lead">${over ? 'This goal is over, so its plan is fixed.' : 'Add, remove, reorder or hand a step to another role. Steps that have started stay as they are. The Planner re-checks the plan and says what changed before you confirm.'}</p>
      <ol className="mr-pe-list" aria-label="Plan steps in order">${plan.map(function (s, i) {
        var ed = !over && anyEdit(s), owners = ownerOptions(s.agentId);
        return html`<li key=${s.id} className="mr-pe-row" data-step=${s.id}>
          <span className="mr-pe-n">${i + 1}</span>
          <span className="mr-pe-t">${s.title}<span className="mr-pe-s"> ${DOT} ${s.status}</span></span>
          <label className="mr-pe-own"><span className="sr-only-l">Owner of ${s.title}</span>
            <select value=${s.agentId} disabled=${!ed} aria-label=${'Owner of ' + s.title} onChange=${function (e) { ask({ op: 'reassign', stepId: s.id, agentId: e.target.value }); }}>${owners.map(function (o) { return html`<option key=${o.id} value=${o.id}>${o.label}</option>`; })}</select></label>
          <span className="mr-pe-btns">
            <${Sq} label=${'Move ' + s.title + ' up'} disabled=${!ed || i < 2} onClick=${function () { ask({ op: 'move', stepId: s.id, dir: 'up' }); }}>Up<//>
            <${Sq} label=${'Move ' + s.title + ' down'} disabled=${!ed || i >= plan.length - 1} onClick=${function () { ask({ op: 'move', stepId: s.id, dir: 'down' }); }}>Down<//>
            <${Sq} label=${'Remove ' + s.title} disabled=${!ed || s.kind === 'goal' || s.kind === 'monitor'} onClick=${function () { ask({ op: 'remove', stepId: s.id }); }}>Remove<//>
          </span></li>`; })}</ol>
      ${over ? null : html`<div className="mr-pe-add">
        <label>Add a step <select id="mr-pe-kind" value=${nw.kind} onChange=${function (e) { setNw(Object.assign({}, nw, { kind: e.target.value })); }}>${Object.keys(KIND_WORDS).map(function (k) { return html`<option key=${k} value=${k}>${KIND_WORDS[k]}</option>`; })}</select></label>
        <label>Name it <input id="mr-pe-title" type="text" maxLength="120" value=${nw.title} placeholder="Optional" onChange=${function (e) { setNw(Object.assign({}, nw, { title: e.target.value })); }} /></label>
        <label>After <select id="mr-pe-after" value=${nw.after} onChange=${function (e) { setNw(Object.assign({}, nw, { after: e.target.value })); }}><option value="">Before monitoring</option>${plan.map(function (s) { return html`<option key=${s.id} value=${s.id}>${trunc(s.title, 40)}</option>`; })}</select></label>
        <${Sq} id="mr-pe-add" className="mr-sq--wide" label="Preview the new step" onClick=${function () { ask({ op: 'add', kind: nw.kind, title: nw.title, after: nw.after || undefined }); }}>Preview<//>
      </div>`}
      ${pend ? html`<div className="mr-pe-prev" id="mr-pe-preview" role="group" aria-label="Preview of your edit">
        <p className="mr-pe-lead"><b>${agentName('lead')}</b> would say: ${pend.text}</p>
        <ul className="mr-pe-diff">${pend.diff.map(function (d, i) { return html`<li key=${i}><b>${d.what}</b>${d.from ? html` <s>${d.from}</s>` : null}${d.to ? html` ${d.from ? '→ ' : ''}${d.to}` : null}</li>`; })}</ul>
        <p className="mr-pe-rev">Reversible: steps you add or move can be taken out again. Nothing sends because of a plan edit.</p>
        <div className="mr-pe-act"><button type="button" className="mr-sq mr-sq--wide mr-sq--go" id="mr-pe-apply" onClick=${apply}>Apply this change</button><button type="button" className="mr-sq mr-sq--wide" onClick=${function () { setPend(null); }}>Cancel</button></div>
      </div>` : null}
      <${Msg} text=${err} />
    </div>`;
  }

  function Milestones(p) {
    var React = R(), m = p.m, w = p.world, M = MC.missions, ts = React.useState(''), title = ts[0], setTitle = ts[1], ds = React.useState(''), due = ds[0], setDue = ds[1];
    var ss = React.useState(''), step = ss[0], setStep = ss[1], es = React.useState(null), err = es[0], setErr = es[1];
    var over = m.status === 'done' || m.status === 'stopped', list = m.milestones || EMPTY;
    function add() {
      var day = due ? MC.time.dayOfYmd(due) : null;
      var r = dispatchA('mission/milestone', { id: m.id, op: 'add', title: title, due: day === undefined ? null : day, stepId: step || undefined });
      if (r.ok) { setTitle(''); setDue(''); setStep(''); setErr(null); } else setErr(r.error);
    }
    var WORD = { done: 'Reached', late: 'Late', open: 'Open' };
    return html`<div className="mr-ms" id="mr-milestones">
      ${list.length ? html`<ul className="mr-ms-list" aria-label="Milestones">${list.map(function (x) {
        var s = M.milestoneState(w, m, x);
        return html`<li key=${x.id} className=${cx('mr-ms-row', 'is-' + s)} data-ms=${x.id}>
          <span className=${cx('mr-ms-st', 'is-' + s)}>${WORD[s]}</span>
          <span className="mr-ms-t">${x.title}${isInt(x.due) ? html` <span className="mr-pe-s">${DOT} due ${dayShort(x.due)}</span>` : null}${x.stepId ? html` <span className="mr-pe-s">${DOT} follows a step</span>` : null}</span>
          <span className="mr-pe-btns">
            ${x.stepId ? null : html`<${Sq} label=${(x.done ? 'Reopen ' : 'Mark reached: ') + x.title} onClick=${function () { dispatchA('mission/milestone', { id: m.id, op: 'done', milestoneId: x.id, on: !x.done }); }}>${x.done ? 'Reopen' : 'Reached'}<//>`}
            <${Sq} label=${'Remove milestone ' + x.title} onClick=${function () { dispatchA('mission/milestone', { id: m.id, op: 'remove', milestoneId: x.id }); }}>Remove<//>
          </span></li>`; })}</ul>` : html`<p className="hm-quiet">No milestones yet. Add a checkpoint, such as “Audience approved” by a date.</p>`}
      ${over ? null : html`<div className="mr-pe-add">
        <label>Milestone <input id="mr-ms-title" type="text" maxLength="100" value=${title} onChange=${function (e) { setTitle(e.target.value); }} /></label>
        <label>Due <input id="mr-ms-due" type="date" value=${due} onChange=${function (e) { setDue(e.target.value); }} /></label>
        <label>Reached when <select id="mr-ms-step" value=${step} onChange=${function (e) { setStep(e.target.value); }}><option value="">I mark it</option>${(m.plan || EMPTY).map(function (s) { return html`<option key=${s.id} value=${s.id}>${trunc(s.title, 36)} is done</option>`; })}</select></label>
        <${Sq} id="mr-ms-add" className="mr-sq--wide" label="Add the milestone" disabled=${!title.trim()} onClick=${add}>Add<//>
      </div>`}
      <${Msg} text=${err} />
    </div>`;
  }
  function isInt(x) { return fin(x) && Math.floor(x) === x; }

  function GoalLinks(p) {
    var React = R(), m = p.m, w = p.world, M = MC.missions, es = React.useState(null), err = es[0], setErr = es[1], ps = React.useState(''), par = ps[0], setPar = ps[1], ds = React.useState(''), dep = ds[0], setDep = ds[1];
    var others = M.list(w).filter(function (x) { return x.id !== m.id; }), kids = M.children(w, m.id);
    function run(payload) { var r = dispatchA('mission/link', Object.assign({ id: m.id }, payload)); setErr(r.ok ? null : r.error); return r; }
    var parent = m.parentId ? others.filter(function (x) { return x.id === m.parentId; })[0] : null;
    var waits = (m.dependsOn || EMPTY).map(function (id) { return M.get(w, id); }).filter(Boolean);
    var gl = function (x) { return html`<a href=${'#missions/' + x.id} onClick=${function (e) { e.preventDefault(); MC.nav.go('missions', x.id); }}>${trunc(x.goalText, 70)}</a>`; };
    return html`<div className="mr-lk" id="mr-links">
      <p className="mr-lk-row">${parent ? html`Part of ${gl(parent)} <${Sq} label="Make this a goal of its own" onClick=${function () { run({ op: 'parent', parentId: null }); }}>Detach<//>` : 'Not part of a bigger goal.'}</p>
      ${parent ? null : html`<div className="mr-pe-add"><label>Make it part of <select id="mr-lk-parent" value=${par} onChange=${function (e) { setPar(e.target.value); }}><option value="">Choose a goal</option>${others.map(function (x) { return html`<option key=${x.id} value=${x.id}>${trunc(x.goalText, 60)}</option>`; })}</select></label>
        <${Sq} id="mr-lk-parent-go" className="mr-sq--wide" label="Make it a sub-goal" disabled=${!par} onClick=${function () { if (run({ op: 'parent', parentId: par }).ok) setPar(''); }}>Set<//></div>`}
      ${kids.length ? html`<p className="mr-lk-row">Sub-goals: ${kids.map(function (x, i) { return html`<span key=${x.id}>${i ? ', ' : ''}${gl(x)}</span>`; })}</p>` : null}
      <p className="mr-lk-row">${waits.length ? 'Waits for: ' : 'Does not wait for any other goal.'}${waits.map(function (x, i) { return html`<span key=${x.id}>${i ? ', ' : ''}${gl(x)} <span className="mr-pe-s">(${x.status === 'done' ? 'finished' : x.status === 'stopped' ? 'stopped' : 'in progress'})</span> <${Sq} label=${'Stop waiting for ' + x.goalText} onClick=${function () { run({ op: 'undepend', otherId: x.id }); }}>Remove<//></span>`; })}</p>
      <div className="mr-pe-add"><label>Wait for <select id="mr-lk-dep" value=${dep} onChange=${function (e) { setDep(e.target.value); }}><option value="">Choose a goal</option>${others.filter(function (x) { return (m.dependsOn || EMPTY).indexOf(x.id) < 0; }).map(function (x) { return html`<option key=${x.id} value=${x.id}>${trunc(x.goalText, 60)}</option>`; })}</select></label>
        <${Sq} id="mr-lk-dep-go" className="mr-sq--wide" label="Wait for that goal" disabled=${!dep} onClick=${function () { if (run({ op: 'depends', otherId: dep }).ok) setDep(''); }}>Wait<//></div>
      <p className="mr-pe-s">While it waits, this goal starts no new step. Steps already running finish.</p>
      <${Msg} text=${err} />
    </div>`;
  }

  function GoalTests(p) {
    var React = R(), m = p.m, w = p.world, M = MC.missions, es = React.useState(null), err = es[0], setErr = es[1], os = React.useState(null), offer = os[0], setOffer = os[1];
    var tests = M.testsOf(w, m), over = m.status === 'done' || m.status === 'stopped';
    function show(kind) { var o = M.testOffer(w, m, kind); if (o.ok) { setErr(null); setOffer(o); } else { setOffer(null); setErr(o.error); } }
    function create() {
      var c = dispatchA('experiment/create', offer.payload);
      if (!c.ok) { setErr(c.error || 'The test could not be created.'); return; }
      var l = dispatchA('mission/test', { id: m.id, op: 'add', experimentId: c.created && c.created[0] });
      if (l.ok) { setOffer(null); setErr(null); toast('Test added as a draft. Start it in Results, Experiments.'); } else setErr(l.error);
    }
    var X = MC.experiments;
    return html`<div className="mr-ts" id="mr-tests">
      ${tests.length ? html`<ul className="mr-ts-list" aria-label="Tests on this goal">${tests.map(function (ex) {
        var rd = null; try { rd = X.readout(w, ex); } catch (e) { rd = null; }
        return html`<li key=${ex.id} className="mr-ts-row"><span><b>${ex.kind === 'holdout' ? 'Holdout' : 'Test'}</b> ${DOT} ${ex.question}<br /><span className="mr-pe-s">${ex.status === 'draft' ? 'Draft. Not started.' : (rd && rd.text ? rd.text : 'Not enough data yet.')}</span></span>
          <a href="#analytics" onClick=${function (e) { e.preventDefault(); MC.nav.go('analytics', { tab: 'experiments' }); }}>Open</a>
          <${Sq} label=${'Take off this goal: ' + ex.question} onClick=${function () { dispatchA('mission/test', { id: m.id, op: 'remove', experimentId: ex.id }); }}>Remove<//></li>`; })}</ul>`
        : html`<p className="hm-quiet">No test or holdout on this goal yet. The Experiment Lead sizes one from the goal’s campaign.</p>`}
      ${over ? null : html`<div className="mr-pe-add"><${Sq} id="mr-ts-ab" className="mr-sq--wide" label="Test two versions of a message" onClick=${function () { show('variants'); }}>Test two versions<//>
        <${Sq} id="mr-ts-hold" className="mr-sq--wide" label="Hold some people out from every message" onClick=${function () { show('holdout'); }}>Hold some people out<//></div>`}
      ${offer ? html`<div className="mr-pe-prev" id="mr-ts-offer"><p className="mr-pe-lead"><b>${agentName('optimizer')}</b> would set it up: ${offer.sentence}</p>
        <p className="mr-pe-rev">It is created as a draft and linked to this goal. Nothing changes who gets a message until you start it.</p>
        <div className="mr-pe-act"><button type="button" className="mr-sq mr-sq--wide mr-sq--go" id="mr-ts-create" onClick=${create}>Create the draft</button><button type="button" className="mr-sq mr-sq--wide" onClick=${function () { setOffer(null); }}>Cancel</button></div></div>` : null}
      <${Msg} text=${err} />
    </div>`;
  }

  function GoalHistory(p) {
    var h = MC.missions.history(p.world, p.m), now = p.world.meta.tick, shown = h.slice(0, 30);
    return html`<ul className="act-list mr-hist" id="mr-history" aria-label="Goal history">${shown.map(function (x) { return html`<li key=${x.key} className="act-row"><span className="act-who">${x.by}<time>${ago(x.tick, now)}</time></span><span className="act-text">${x.text}</span></li>`; })}</ul>`;
  }

  function PostMortem(p) {
    var pm = p.m.postmortem;
    if (!pm) return (p.m.status === 'done' || p.m.status === 'stopped') ? html`<p className="hm-quiet">The Planner writes the post-mortem at the next daily check.</p>` : null;
    return html`<section className="mr-pm" id="mr-postmortem" aria-labelledby="mr-pm-h">
      <h2 id="mr-pm-h" className="mr-h">How it went <span className="mr-pe-s">${DOT} written by ${agentName('lead')}, ${ago(pm.tick, p.now)}</span></h2>
      <ul className="act-list">${pm.lines.map(function (l, i) { return html`<li key=${i}>${l.route ? html`<a href=${'#' + (l.route.route || l.route)} onClick=${function (e) { e.preventDefault(); MC.nav.go(l.route.route || l.route, l.route.focus); }}>${l.text}</a>` : l.text}</li>`; })}</ul>
    </section>`;
  }

  function GoalDepth(p) {
    var D = MC.ui && MC.ui.Details, w = p.world, m = p.m;
    if (!D) return null;
    var n = (m.milestones || EMPTY).length, late = (m.milestones || EMPTY).filter(function (x) { return MC.missions.milestoneState(w, m, x) === 'late'; }).length;
    return html`<div className="mr-depth">
      <${PostMortem} m=${m} now=${w.meta.tick} />
      <${D} summary="Edit the plan"><${PlanEditor} world=${w} m=${m} /><//>
      <${D} summary=${'Milestones' + (n ? ' (' + n + (late ? ', ' + late + ' late' : '') + ')' : '')}><${Milestones} world=${w} m=${m} /><//>
      <${D} summary="Sub-goals and waiting on other goals"><${GoalLinks} world=${w} m=${m} /><//>
      <${D} summary=${'Tests and holdout' + ((m.testIds || EMPTY).length ? ' (' + m.testIds.length + ')' : '')}><${GoalTests} world=${w} m=${m} /><//>
      <${D} summary="History"><${GoalHistory} world=${w} m=${m} /><//>
    </div>`;
  }
  function PinButton(p) {
    var HM = MC.home, on = HM && HM.isPinned(p.world, 'goal', p.m.id);
    if (!HM) return null;
    return html`<button type="button" className="mr-pin" id="mr-pin" aria-pressed=${on ? 'true' : 'false'} onClick=${function () { dispatchA('home/pin', { kind: 'goal', id: p.m.id, on: !on }); }}>${on ? 'Unpin from Home' : 'Pin to Home'}</button>`;
  }
  function HeldLine(p) {
    var held = MC.missions.blockedBy ? MC.missions.blockedBy(p.world, p.m) : EMPTY, parent = p.m.parentId ? MC.missions.get(p.world, p.m.parentId) : null;
    if (!held.length && !parent) return null;
    return html`<p className="mr-held" id="mr-held">${held.length ? 'Waiting for “' + trunc(held[0].goalText, 60) + '” to finish' + (held.length > 1 ? ' and ' + (held.length - 1) + ' more' : '') + ' before the next step starts. ' : ''}${parent ? 'Part of “' + trunc(parent.goalText, 60) + '”.' : ''}</p>`;
  }
  function Templates() {
    var D = MC.ui && MC.ui.Details, w = getWorld(), ts = MC.missions.goalTemplates ? MC.missions.goalTemplates(w) : EMPTY;
    if (!D || !ts.length) return null;
    function use(t) { try { MC.uiStore.set({ goalPrefill: t.sentence, drawer: 'goal' }); } catch (e) { /* shell not ready */ } }
    return html`<${D} summary="Start from a template"><ul className="mr-tpl" id="mr-templates" aria-label="Goal templates">${ts.map(function (t) {
      return html`<li key=${t.id} className="mr-tpl-row" data-template=${t.id}><span><b>${t.title}</b><br /><span className="mr-pe-s">${t.plan}</span><br /><span className="mr-tpl-s">${t.sentence}</span></span>
        <button type="button" className="mr-sq mr-sq--wide" aria-label=${'Use this template: ' + t.title} onClick=${function () { use(t); }}>Use this</button></li>`; })}</ul><//>`;
  }

  /* ======================= Goals list (#missions) ======================= */
  function openNewGoal() { try { MC.uiStore.set({ drawer: 'goal' }); } catch (e) { /* shell not ready */ } }
  /* P8-A: Plan is one view of Goals, "Budget and scenarios" (#goals/budget; the old #plan redirects here). */
  function GoalsSwitch(p) {
    var Seg = MC.ui && MC.ui.Segmented;
    if (!Seg) return null;
    return html`<div className="mr-gview"><${Seg} id="mr-view" label="Goals view" size="sm" value=${p.view}
      options=${[{ value: 'list', label: 'Goals' }, { value: 'budget', label: 'Budget and scenarios' }]}
      onChange=${function (v) { MC.nav.go('missions', v === 'budget' ? 'budget' : null); }} /></div>`;
  }
  function BudgetPane() {
    var React = R(), st = React.useState(0), bump = st[1];
    React.useEffect(function () { if (!(MC.views && MC.views.plan) && MC.loadView) MC.loadView('plan').then(function () { bump(function (n) { return n + 1; }); }, function () { /* shown below */ }); }, []);
    var Plan = MC.views && MC.views.plan, Btn = MC.ui && MC.ui.Button;
    var newBtn = Btn ? html`<${Btn} kind="primary" onClick=${openNewGoal}>New goal<//>` : null;
    return html`<section className="v-missions v-goals v-budget" aria-label="Goals, budget and scenarios">
      <header className="mr-page-head">
        <div><h1 className="mr-goal-h" id="page-title" tabIndex="-1">Goals</h1>
          <p className="mr-status">How the quarter's money is split across your goals, and what a different split would do.</p></div>
        <div className="mr-head-acts">${MC.ui && MC.ui.LeadAgent ? html`<${MC.ui.LeadAgent} route="plan" label="your budget" />` : null}${newBtn}</div>
      </header>
      <${GoalsSwitch} view="budget" />
      ${Plan ? html`<${Plan} embedded=${true} />` : html`<p className="mr-status" role="status">Loading the budget${'…'}</p>`}
    </section>`;
  }
  function GoalsList(p) {
    var G = MC.goalUi, Btn = MC.ui && MC.ui.Button, E = MC.ui && MC.ui.EmptyState, w = p.world;
    var live = p.missions.filter(function (m) { return m.status !== 'done' && m.status !== 'stopped'; });
    var past = p.missions.filter(function (m) { return m.status === 'done' || m.status === 'stopped'; });
    var newBtn = Btn ? html`<${Btn} kind="primary" onClick=${openNewGoal}>New goal<//>` : html`<button type="button" onClick=${openNewGoal}>New goal</button>`;
    var waiting = 0; live.forEach(function (m) { waiting += openAsks(m).length; });
    return html`<section className="v-missions v-goals" aria-label="Goals">
      <header className="mr-page-head">
        <div><h1 className="mr-goal-h" id="page-title" tabIndex="-1">Goals</h1>
          <p className="mr-status">${live.length ? live.length + (live.length === 1 ? ' goal' : ' goals') + ' in progress' + (waiting ? ' · ' + waiting + (waiting === 1 ? ' decision needs you' : ' decisions need you') : '') + '.' : 'No goals in progress.'}</p></div>
        <div className="mr-head-acts">${MC.ui && MC.ui.LeadAgent ? html`<${MC.ui.LeadAgent} route="missions" label="your goals" />` : null}${newBtn}</div>
      </header>
      <${GoalsSwitch} view="list" />
      <${Templates} />
      ${p.missions.length && G ? html`
        ${live.length ? html`<${G.GoalRows} world=${w} goals=${live} />` : null}
        ${past.length ? html`<h2 className="mr-h mr-past-h">Finished and stopped</h2><${G.GoalRows} world=${w} goals=${past} />` : null}`
        : (E ? html`<${E} title="No goals yet" body="Say the outcome, the deadline and any limits. Agents plan it, do the work and ask you only for decisions." action=${newBtn} />` : null)}
    </section>`;
  }

  /* Pause or resume this goal and the campaigns it made: the same sentence and Undo as the palette, the Goals list and the Inbox */
  function GoalControls(p) {
    var React = R(), w = p.world, m = p.m, es = React.useState(null), err = es[0], setErr = es[1], Btn = MC.ui && MC.ui.Button;
    var cs = campaignIds(w, m).map(function (id) { return w.campaigns.byId[id]; }).filter(function (c) { return c && (c.status === 'live' || c.status === 'paused'); });
    var live = m.status !== 'done' && m.status !== 'stopped';
    if (!live && !cs.length) return null;
    function say(r) { setErr(r && r.ok === false ? (r.error || r.message || 'That did not go through.') : null); }
    function B(o) { return Btn ? html`<${Btn} key=${o.id} kind="ghost" size="sm" id=${o.id} onClick=${o.run}>${o.label}<//>` : html`<button key=${o.id} type="button" id=${o.id} onClick=${o.run}>${o.label}</button>`; }
    return html`<div className="mr-ctl" role="group" aria-label="Pause or resume">
      ${live ? B({ id: 'mr-pause-goal', label: m.status === 'paused' ? 'Resume goal' : 'Pause goal', run: function () { say(MC.missions.setStatusAndTell(m.id, m.status === 'paused' ? 'running' : 'paused')); } }) : null}
      ${cs.map(function (c) { return B({ id: 'mr-camp-' + c.id, label: (c.status === 'live' ? 'Pause ' : 'Resume ') + trunc(c.name, 34), run: function () { say(MC.commands.campaignControl(c.status === 'live' ? 'pause' : 'resume', c.id)); } }); })}
      ${err ? html`<span className="dec-err mr-err" role="alert">${err}</span>` : null}
    </div>`;
  }

  /* ======================= Goal page (#missions/<id>) ======================= */
  function GoalPage(p) {
    var React = R(), w = p.world, m = p.m, useState = React.useState;
    /* P8-G: the selected step is an agent session (evidence, typed activity, reviewer, undo); its id lives in the address (?session=g.<goal>.<step>) so a reload or a shared link restores it */
    var ss = useState(function () { var f = MC.uiStore && MC.uiStore.getState().focus.missions, ps = f && f.session && MC.sessions ? MC.sessions.parse(f.session) : null; return ps && ps.kind === 'step' && ps.mission === m.id ? ps.step : null; }), selStep = ss[0], setSelStep = ss[1];
    function pickStep(id, persist) { setSelStep(id); if (persist && MC.views.openSession && MC.sessions) MC.views.openSession('missions', MC.sessions.idOf.step(m.id, id)); }
    var es = useState(null), error = es[0], setError = es[1];
    var fs = useState(0), focusTick = fs[0], setFocusTick = fs[1];
    var bs = useState(false), busy = bs[0], setBusy = bs[1];
    var lay = React.useMemo(function () { return layout(m); }, [m]);
    function answer(ask, option) {
      setBusy(true);
      var r = MC.missions.answerAndTell(m.id, ask.id, option);
      setBusy(false);
      setError(r && r.ok ? null : (r && r.error) || 'That did not go through.');
    }
    var tick = w.meta.tick, camp = campaignOf(w, m), seg = segmentOf(w, m), pr = progressOf(w, m);
    var tot = totalsFromMetrics(metricsOf(w, m)) || { sent: 0, deliv: 0, reached: null, rev: 0, cost: 0, conv: 0 };
    var whyStep = (m.plan || EMPTY).filter(function (x) { return x.id === selStep && x.decision; })[0] || null;
    if (!whyStep) {
      var withDec = (m.plan || EMPTY).filter(function (x) { return x.decision && (x.decision.options || x.decision.why) && x.status !== 'queued'; });
      withDec.sort(function (a, b) { return (b.doneTick || b.startedTick || 0) - (a.doneTick || a.startedTick || 0); });
      whyStep = withDec[0] || null;
    }
    var asks = openAsks(m), ask = asks[0], sentence = statusSentence(w, m, tot, seg, camp), anyWork = workingSteps(m).length > 0;
    var Btn = MC.ui && MC.ui.Button, G = MC.goalUi, flash = {};
    var primary = ask
      ? { label: 'Review decision', run: function () { var el = document.getElementById('mr-ask-q'); if (el) { el.scrollIntoView({ block: 'center' }); } } }
      : (m.status === 'done' || m.status === 'stopped' ? null : { label: 'Steer this goal', run: function () { if (MC.ui.companion) MC.ui.companion.setOpen('goal', true); window.setTimeout(function () { var el = document.getElementById('cp-in-goal'); if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); } }, 60); } });
    var Route = MC.ui && MC.ui.Route, Pace = MC.ui && MC.ui.RoutePace, O = MC.owner;
    /* Round 8 K: the marker from the last time this goal was opened is read once here; leaving the page moves it (UI state, not logged) */
    var seenMark = React.useMemo(function () { return O ? O.mark(m.id) : null; }, [m.id]);
    React.useEffect(function () { return function () { if (O) O.touch(getWorld(), (getWorld().missions.byId || {})[m.id] || m); }; }, [m.id]);
    return html`<section className="v-missions" aria-label="Goal">
      <p className="mr-crumb"><a href="#missions" onClick=${function (e) { e.preventDefault(); MC.nav.go('missions'); }}>Goals</a><${PinButton} world=${w} m=${m} /></p>
      <header className="mr-goal">
        <div className="mr-goal-t">
          <h1 className="mr-goal-h" id="page-title" tabIndex="-1" data-tour="goal">${m.goalText}</h1>
          ${O ? html`<${O.Line} world=${w} m=${m} since=${true} mark=${seenMark} className="mr-own" />` : null}
          <${Verdict} world=${w} m=${m} progress=${pr} />
          <p className="mr-status">${sentence.map(function (x, i) { return typeof x === 'string' ? x : x.fig && MC.ui && MC.ui.Fig ? html`<${MC.ui.Fig} key=${i} agent=${'goal:' + m.id} spec=${x.fig}>${x.b}<//>` : html`<${Live} key=${i} text=${x.b} />`; })}</p>
          ${primary ? (Btn ? html`<${Btn} kind=${ask ? 'secondary' : 'primary'} onClick=${primary.run}>${primary.label}<//>` : html`<button type="button" onClick=${primary.run}>${primary.label}</button>`) : null}
          <${GoalControls} world=${w} m=${m} />
          <${HeldLine} world=${w} m=${m} />
        </div>
        ${Pace ? html`<${Pace} world=${w} m=${m} />` : null}
      </header>
      ${Route ? html`<${Route} world=${w} m=${m} busy=${busy} error=${error} onAnswer=${answer} qid="mr-ask-q" />` : null}
      <${GoalThread} m=${m} world=${w} seenMark=${seenMark} />
      <div className="mr-main">
        <div className="mr-center">
          <div className="mr-facts"><${Meta} world=${w} m=${m} progress=${pr} /><${MissionLinks} world=${w} m=${m} /></div>
          ${MC.ui && MC.ui.PolicyStrip ? html`<${MC.ui.PolicyStrip} goalId=${m.id} />` : null}
          ${/* Phase 7 N2 (D15): comments and "why" questions on this goal */ ''}
          ${MC.views && MC.views.Comments ? html`<${MC.views.Comments} kind="mission" id=${m.id} />` : null}
          <section className="mr-board" aria-labelledby="mr-plan-h">
            <h2 id="mr-plan-h" className="mr-h">Plan</h2>
            <div className="mr-board-lanes">
              <${Board} m=${m} world=${w} lay=${lay} flash=${flash} selId=${selStep || (whyStep ? whyStep.id : null)} onSelect=${pickStep} />
            </div>
            <p className="mr-board-foot">${m.status === 'paused' ? 'Paused. Steer to resume.' : m.status === 'done' ? 'This goal is finished.' : m.status === 'stopped' ? 'This goal was stopped.' : ask ? 'Waiting on your decision. Steps that do not depend on it continue.' : anyWork ? 'Work in progress. Status updates as steps finish.' : m.phase === 'monitoring' ? 'The plan is in place. Insight Analyst checks results every morning.' : 'Next steps start as soon as their inputs are ready.'}</p>
          </section>
          <${GoalDepth} world=${w} m=${m} />
          ${selStep ? html`<${StepWhy} step=${whyStep} world=${w} m=${m} />` : null}
          ${MC.views.AgentSession && MC.sessions && (function () { var sid = selStep; return sid && (m.plan || EMPTY).some(function (x) { return x.id === sid; }) ? html`<div className="mr-sess" id="mr-session"><h2 className="mr-h">Evidence for this step</h2><${MC.views.AgentSession} id=${MC.sessions.idOf.step(m.id, sid)} world=${w} /></div>` : null; })()}
          ${MC.ui && MC.ui.Details ? html`<${MC.ui.Details} summary="Everything this goal made, in full" className="mr-bay-d"><div className="mr-bay">
            <${Artifacts} world=${w} m=${m} camp=${camp} seg=${seg} flash=${flash} />
            <${Counters} tot=${tot} camp=${camp} />
          </div><//>` : null}
        </div>
        <aside className="mr-side" aria-label="Activity">
          <${Activity} m=${m} now=${tick} />
        </aside>
      </div>
    </section>`;
  }

  /* ======================= lane Q: steer by replying in the goal's thread ======================= */
  /* The companion pane on the goal page. You reply in a sentence; the Lead answers with the change drawn on the route (steps added, dropped, moved) and
     you accept it, which is the same mission/steer action the old Steer box made. "What would make this miss?" gives the pre-mortem with a step for each risk. */
  function usePaneOpen(surface) {
    var React = R(), st = React.useState(0), CP = MC.ui && MC.ui.companion;
    React.useEffect(function () { if (!CP || !CP.subscribe) return undefined; return CP.subscribe(function () { st[1](function (n) { return n + 1; }); }); }, []);
    return !!(CP && CP.isOpen && CP.isOpen(surface));
  }
  function GoalThread(p) {
    var React = R(), m = p.m, CP = MC.ui && MC.ui.companion, T = MC.threads, open = usePaneOpen('goal');
    var info = React.useMemo(function () { return MC.moments.goalInfo(m); }, [m.id, m.goalText]);
    var host = React.useMemo(function () {
      return { send: function (t, extra) { CP.setOpen('goal', true); return T.send(assign2({}, info, { model: T.SONNET }), t, extra); }, keep: function () {}, drop: function () {}, stale: function () { return false; } };
    }, [info]);
    React.useEffect(function () {
      if (!MC.moments) return undefined;
      return MC.moments.subscribe(function (mo) { var th = T.get(getWorld(), mo.threadId); if (th && th.key === T.key(info)) CP.setOpen('goal', true); });
    }, [info]);
    React.useEffect(function () { return function () { CP.setOpen('goal', false); }; }, [m.id]);
    if (!CP || !CP.Pane || !T) return null;
    var done = m.status === 'done' || m.status === 'stopped', chips = done ? [] : ['What would make this miss?', 'No SMS', 'Keep the discount under 10%', 'Pause until Monday'];
    return html`<section className="gq" id="goal-thread" aria-label="Talk to the Lead about this goal">
      ${open ? html`<${CP.Pane} surface="goal" info=${info} host=${host} className="cp--goal" first=${MC.owner ? html`<${MC.owner.Row} world=${p.world} m=${m} mark=${p.seenMark} className="own-first" />` : null} />` : html`<${CP.Status} surface="goal" info=${info} />`}
      ${chips.length ? html`<div className="gq-chips" role="group" aria-label="Things to say">${chips.map(function (c) { return html`<button key=${c} type="button" className="gq-chip" onClick=${function () { host.send(c); }}>${c}</button>`; })}</div>` : null}
    </section>`;
  }
  function assign2() { return Object.assign.apply(Object, arguments); }

  function Goals(props) {
    useStoreTick();
    var focusId = MC.hooks.useUi ? MC.hooks.useUi(function (u) { return u.missionFocus || null; }) : null;
    var gview = MC.hooks.useUi ? MC.hooks.useUi(function (u) { return u.goalsView || null; }) : null;
    var w = getWorld();
    if (!w) return html`<section className="v-missions"><h1 className="mr-goal-h" id="page-title" tabIndex="-1">Goals</h1><p className="mr-status">Loading…</p></section>`;
    var missions = w.missions ? MC.missions.list(w) : EMPTY;
    var id = (props && (props.id || props.missionId)) || focusId || hashId();
    var m = id ? missions.filter(function (x) { return x.id === id; })[0] : null;
    if (!m && gview === 'budget') return html`<${BudgetPane} />`;
    return m ? html`<${GoalPage} key=${m.id} world=${w} m=${m} />` : html`<${GoalsList} world=${w} missions=${missions} />`;
  }

  MC.views.missions = Goals;
})();
