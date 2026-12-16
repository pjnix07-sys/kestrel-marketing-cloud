/* Marketing Cloud - Campaigns view (#campaigns): MC.views.campaigns.
   Opens on the Board with one primary action (Plan a campaign). List and Calendar are tabs.
   Campaign detail keeps dense material (journey, content, audience, budget, activity) behind tabs.
   The Planner turns a brief into a plan through MC.runtime.preview('planner', ...) and degrades to a
   plain draft when the Campaign Manager is not loaded. Dates are calendar dates and relative times;
   no clock or tick is ever shown. Editors live in local drafts and never get replaced by a tick. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};

  var DASH = '–', MID = ' · ', ARROW = '→', ELL = '…', LARR = '←';
  var EMPTY = [];
  var EMPTY_OBJ = {};

  function h() { return MC.html.apply(null, arguments); }

  /* Where this campaign sits in the story: mission, the agent that made / last changed it, audience, messages (MC.ui.Xref). */
  function MadeBy(p) {
    var C = MC.ui && MC.ui.Xref;
    return C ? h`<${C} kind=${p.kind} id=${p.id} className="cm-xref" />` : null;
  }
  function R() { return window.React; }
  function fin(x) { return typeof x === 'number' && isFinite(x); }
  function cx() {
    var out = [];
    for (var i = 0; i < arguments.length; i++) if (arguments[i]) out.push(arguments[i]);
    return out.join(' ');
  }
  function has(o, k) { return !!o && typeof o[k] === 'function'; }
  function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }
  function getWorld() { return MC.store && has(MC.store, 'getState') ? MC.store.getState() : null; }

  /* ---------------- formatting (MC.fmt with fallbacks) ---------------- */
  function commas(n) { return String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function tryFmt(name, a, b) {
    try { if (MC.fmt && typeof MC.fmt[name] === 'function') { var r = MC.fmt[name](a, b); if (r != null) return String(r); } } catch (e) { /* fallback */ }
    return null;
  }
  function money(n, compact) { return fin(n) ? (tryFmt('money', n, compact ? { compact: true } : undefined) || ((n < 0 ? '-$' : '$') + commas(n))) : DASH; }
  function num(n, compact) { return fin(n) ? (tryFmt('num', n, compact ? { compact: true } : undefined) || commas(n)) : DASH; }
  function pct(p, dp) { return fin(p) ? (tryFmt('pct', p, dp) || (p * 100).toFixed(dp == null ? 1 : dp) + '%') : DASH; }
  function ratio(x) { return fin(x) ? (tryFmt('ratio', x) || x.toFixed(1) + '×') : DASH; }
  function delta(r) { return fin(r) ? (tryFmt('delta', r) || ((r > 0 ? '+' : '') + (r * 100).toFixed(1) + '%')) : DASH; }
  function dayShort(d) { return fin(d) ? (tryFmt('dayShort', d) || 'Day ' + (d + 1)) : DASH; }
  function dayLabel(d) { return fin(d) ? (tryFmt('dayLabel', d) || 'Day ' + (d + 1)) : DASH; }
  function hourLabel(hr) { return hr === 'adaptive' ? 'Adaptive' : (fin(hr) ? (tryFmt('hour', hr) || hr + ':00') : DASH); }
  function rel(from, now) {
    if (!fin(from) || !fin(now)) return '';
    var r = tryFmt('rel', from, now);
    if (r) return r;
    var d = now - from, a = Math.abs(d);
    if (a < 1) return 'just now';
    var s = a < 24 ? a + 'h' : Math.floor(a / 24) + 'd';
    return d > 0 ? s + ' ago' : 'in ' + s;
  }
  function dayOf(t) { return Math.floor(t / 24); }
  function tickOf(d, hr) { return d * 24 + (hr || 0); }
  // Campaigns end at 00:00 of their end tick: the last full day is the day before.
  function lastDayOf(endTick) { return dayOf(endTick - 1); }
  function dateRange(startTick, endTick, id) {
    if (!fin(startTick) || !fin(endTick)) return DASH;
    // P8-A: one answer for the end date. An always-on program has no end (its stored end tick is only a planning horizon), exactly as the
    // Calendar draws it; every list, card and page uses this same text.
    try { var pc = id && MC.store.getState().campaigns.byId[id]; if (pc && pc.program) return 'From ' + dayShort(dayOf(startTick)) + ', always on'; } catch (e) { /* world not ready */ }
    return dayShort(dayOf(startTick)) + ' ' + DASH + ' ' + dayShort(lastDayOf(endTick));
  }
  function ymd(d) {
    try { if (MC.time && has(MC.time, 'ymd')) return MC.time.ymd(d); } catch (e) { /* none */ }
    return '';
  }
  function dayOfYmd(s) {
    try { if (MC.time && has(MC.time, 'dayOfYmd')) return MC.time.dayOfYmd(s); } catch (e) { /* none */ }
    return null;
  }
  function plural(n, one, many) { return num(n) + ' ' + (n === 1 ? one : many); }

  var CH_ALL = ['email', 'sms', 'push', 'social', 'web'];
  var OWNED = ['email', 'sms', 'push'];
  function chAll() { return (MC.CH && MC.CH.ALL) || CH_ALL; }
  function isOwned(ch) { return ((MC.CH && MC.CH.OWNED) || OWNED).indexOf(ch) >= 0; }
  function chLabel(ch) { return (MC.CH && MC.CH.LABEL && MC.CH.LABEL[ch]) || ch; }
  function chList(chs) { return (chs || EMPTY).map(chLabel).join(MID); }

  var GOALS = ['revenue', 'conversions', 'reactivation', 'engagement', 'launch'];
  var GOAL_LABEL = { revenue: 'Revenue', conversions: 'Conversions', reactivation: 'Reactivation', engagement: 'Engagement', launch: 'Launch' };
  var GOAL_NOUN = { revenue: 'revenue', conversions: 'orders', reactivation: 'reactivations', engagement: 'clicks', launch: 'orders' };
  var GOAL_METRIC = { revenue: 'revenue', conversions: 'conversions', reactivation: 'react', engagement: 'clicks', launch: 'conversions' };
  var TONES = ['practical', 'adventurous', 'warm', 'urgent'];
  var OFFERS = ['none', 'freeship', 'pct15', 'pct25', 'gift'];
  function toneLabel(t) { return (MC.copy && MC.copy.TONE_LABEL && MC.copy.TONE_LABEL[t]) || (t ? t.charAt(0).toUpperCase() + t.slice(1) : DASH); }
  function offerLabel(o) { return (MC.copy && MC.copy.OFFER_LABEL && MC.copy.OFFER_LABEL[o]) || o || DASH; }
  function goalFmt(type, v, compact) { return type === 'revenue' ? money(v, compact) : num(v, compact); }
  function goalText(g) {
    if (!g) return DASH;
    return goalFmt(g.type, g.value, true) + ' of ' + goalFmt(g.type, g.target, true) + (g.type === 'revenue' ? '' : ' ' + (GOAL_NOUN[g.type] || ''));
  }

  var AGENT_NAMES = {
    optimizer: 'Variant Optimizer', sendtime: 'Send-Time Tuner', pacer: 'Budget Pacer', guard: 'Fatigue Guard',
    analyst: 'Insight Analyst', copy: 'Copy Drafter', scout: 'Segment Scout', planner: 'Campaign Manager'
  };
  function agentIdOf(by) { return typeof by === 'string' && by.indexOf('agent:') === 0 ? by.slice(6) : (AGENT_NAMES[by] ? by : null); }
  function agentName(id) {
    if (!id) return '';
    if (id === 'user') return 'You';
    try { var d = MC.runtime && has(MC.runtime, 'def') ? MC.runtime.def(id) : null; if (d && d.name) return d.name; } catch (e) { /* fallback */ }
    return AGENT_NAMES[id] || String(id);
  }

  /* ---------------- store + navigation ---------------- */
  function useSel(sel, eq) {
    var H = MC.hooks || {};
    if (!has(H, 'useSelect')) return undefined;
    return H.useSelect(function (w) { if (!w) return undefined; try { return sel(w); } catch (e) { return undefined; } }, eq);
  }
  function useUiSel(sel, eq) {
    var H = MC.hooks || {};
    return has(H, 'useUi') ? H.useUi(sel, eq) : undefined;
  }
  function call(name, w, a, b) {
    var f = MC.select && MC.select[name];
    if (typeof f !== 'function' || !w) return null;
    try { return f(w, a, b); } catch (e) { return null; }
  }
  function dispatch(type, payload) {
    try {
      if (!MC.store || !has(MC.store, 'dispatch')) return { ok: false, error: 'The workspace is still starting up.' };
      return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' };
    } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }
  function setFocus(patch) {
    try { if (MC.uiStore && has(MC.uiStore, 'setFocus')) MC.uiStore.setFocus('campaigns', patch); } catch (e) { /* noop */ }
  }
  function go(route, patch) {
    try { if (MC.nav && has(MC.nav, 'go')) MC.nav.go(route, patch); else window.location.hash = '#' + route; } catch (e) { /* noop */ }
  }
  function openDetail(id, tab) { setFocus({ mode: 'detail', id: id, tab: tab || 'overview' }); }
  function openApprovals() { try { MC.uiStore.set({ drawer: 'approvals' }); } catch (e) { /* noop */ } }
  function setBriefStore(b) { try { if (MC.uiStore && has(MC.uiStore, 'set')) MC.uiStore.set({ plannerBrief: b }); } catch (e) { /* noop */ } }

  // Selectors added by the Metrics lane: callers guard with this and render a neutral fallback.
  function hasSel(name) { return !!(MC.select && typeof MC.select[name] === 'function'); }
  function pctUnits(x, dp) { return fin(x) ? (Math.abs(x) >= 10 || dp === 0 ? Math.round(x) : Math.round(x * 10) / 10) + '%' : DASH; }
  function signedPct(x) { return fin(x) ? (x > 0 ? '+' : x < 0 ? '−' : '') + pctUnits(Math.abs(x)) : DASH; }
  function scalar(x) { return fin(x) ? x : (x && fin(x.value) ? x.value : (x && fin(x.perPerson) ? x.perPerson : null)); }

  // The next hour a live campaign sends, from its per-channel send hours (calendar-free: "today" or "tomorrow").
  function nextSend(c, tick) {
    var sh = c.sendHour || EMPTY_OBJ, hr = ((tick % 24) + 24) % 24, best = null;
    Object.keys(sh).forEach(function (ch) {
      if (c.channelPaused && c.channelPaused[ch]) return;
      var v = sh[ch];
      if (v === 'adaptive') { if (!best) best = { adaptive: true, ch: ch }; return; }
      if (!fin(v)) return;
      var d = v > hr ? v - hr : v + 24 - hr;
      if (!best || best.adaptive || d < best.d) best = { d: d, hour: v, ch: ch, tomorrow: v <= hr };
    });
    if (best && !best.adaptive && tick + best.d >= c.endTick) return null;
    return best;
  }
  function nextSendText(c, tick) {
    var n = nextSend(c, tick);
    if (!n) return null;
    if (n.adaptive) return 'Sends at each person’s best hour';
    return 'Next send ' + hourLabel(n.hour) + ' ' + (n.tomorrow ? 'tomorrow' : 'today') + ' on ' + chLabel(n.ch);
  }
  // The universal holdout is the one holdout there is (MC.metrics): 5% of every audience is held out from every message.
  function holdoutText() { var w = (MC.store && MC.store.getState ? MC.store.getState() : null); return (MC.metrics && (MC.metrics.holdoutLabel && w ? MC.metrics.holdoutLabel(w) : MC.metrics.HOLDOUT_LABEL)) || null; }
  function FbButton(p) {
    return h`<button type="button" id=${p.id} className=${cx('cm-fbtn', 'is-' + (p.kind || 'secondary'))} onClick=${p.onClick}
      disabled=${!!p.disabled} aria-label=${p['aria-label']} title=${p.title}>${p.children}</button>`;
  }
  function FbPill(p) { return h`<span className=${cx('cm-fpill', 'is-' + (p.tone || 'neutral'))}>${p.children}</span>`; }
  function FbStatusPill(p) { return h`<${FbPill} tone="neutral">${p.children || p.status}<//>`; }
  function FbTabs(p) {
    return h`<div role="tablist" className="cm-ftabs" id=${p.id} aria-label=${p.label}>${(p.tabs || EMPTY).map(function (t) {
      var on = t.id === p.value;
      return h`<button key=${t.id} type="button" role="tab" id=${p.id + '-' + t.id} aria-selected=${on ? 'true' : 'false'}
        className=${cx('cm-ftab', on && 'is-on')} onClick=${function () { p.onChange(t.id); }}>${t.label}</button>`;
    })}</div>`;
  }
  function FbPanel(p) {
    return h`<section id=${p.id} className=${cx('cm-fpanel', p.className)}>
      ${p.title ? h`<header className="cm-fpanel-head"><h2 className="cm-h2">${p.title}</h2>${p.actions || null}</header>` : null}
      ${p.children}
    </section>`;
  }
  var FALLBACK = { Button: FbButton, Pill: FbPill, StatusPill: FbStatusPill, Tabs: FbTabs, Panel: FbPanel };
  function ui(name) { var c = MC.ui && MC.ui[name]; return typeof c === 'function' ? c : (FALLBACK[name] || null); }
  function chart(name) { var c = MC.charts && MC.charts[name]; return typeof c === 'function' ? c : null; }
  function Btn(p) { var B = ui('Button'); return h`<${B} ...${p}>${p.children}<//>`; }
  function Pill(p) { var P = ui('Pill'); return h`<${P} tone=${p.tone} size=${p.size} title=${p.title}>${p.children}<//>`; }
  function Status(p) { var S = ui('StatusPill'); return h`<${S} status=${p.status} />`; }
  function Link(p) {
    return h`<button type="button" id=${p.id} className=${cx('cm-link', p.className)} onClick=${p.onClick} disabled=${p.disabled}
      aria-label=${p['aria-label']}>${p.children}</button>`;
  }
  function Msg(p) {
    if (!p.text) return null;
    return h`<p className=${cx('cm-msg', 'is-' + (p.tone || 'neutral'))} role=${p.tone === 'crit' ? 'alert' : null}>${p.text}</p>`;
  }
  // Calm agent attribution: a small russet dot plus plain text.
  function AgentNote(p) {
    if (!p.text) return null;
    return h`<span className=${cx('cm-agent', p.className)} title=${p.title || p.text}>
      <span className="cm-agent-dot" aria-hidden="true"></span><span className="cm-agent-text">${p.text}</span></span>`;
  }
  function Meter(p) {
    var M = ui('Meter');
    if (M) return h`<${M} value=${p.value} max=${p.max} goal=${p.goal} ghost=${p.ghost} tone=${p.tone} label=${p.label} />`;
    return null;
  }
  function Spark(p) {
    var S = chart('Sparkline');
    if (!S || !p.values || p.values.length < 2 || !p.values.some(function (v) { return v > 0; })) return null;
    return h`<${S} values=${p.values} width=${p.width || 88} height=${p.height || 22} color="chart-1" area=${true} ariaLabel=${p.label} />`;
  }

  /* ---------------- outlook ---------------- */
  function outlookOf(g, status) {
    if (status === 'draft') return { tone: 'neutral', label: 'Draft' };
    if (status === 'scheduled') return { tone: 'accent', label: 'Scheduled' };
    if (!g || !fin(g.outlookPct)) return { tone: 'neutral', label: 'Too early to tell' };
    if (status === 'completed') return { tone: g.outlookPct >= 1 ? 'good' : 'neutral', label: pct(g.outlookPct, 0) + ' of goal' };
    var p = g.outlookPct;
    if (p >= 0.95) return { tone: 'good', label: 'On track' };
    if (p >= 0.75) return { tone: 'warn', label: 'At risk' };
    return { tone: 'crit', label: 'Off track' };
  }


  /* Round 7: an always-on program has no finish line, so its seed target is not a promise. Health is stated in its own terms: this month so far
     against the same days last month ("113 clicks this month, about the same as last month"). A real target (goal.userSet) keeps the usual outlook. */
  /* The logic lives in MC.metrics.programHealth (core, so Node tests cover it); this keeps the local name. */
  function programHealth(w, c) { return MC.metrics && MC.metrics.programHealth ? MC.metrics.programHealth(w, c) : null; }

  /* ---------------- brief helpers (planner) ---------------- */
  function todayOf(w) { return w && w.meta ? dayOf(w.meta.tick) : 0; }
  function defaultBrief(w) {
    if (MC.cbrief && has(MC.cbrief, 'defaults')) return MC.cbrief.defaults(w);   /* P9-D: send kind, holdout and rollout are part of every brief */
    var t = todayOf(w);
    return {
      name: '', goal: { type: 'revenue', target: 20000 }, productFocus: null, segmentId: null, budget: 5000,
      startDay: t + 2, endDay: t + 16, channels: ['email', 'push', 'social'], tone: 'practical', offer: 'none', notes: ''
    };
  }
  // Starting points for a blank planner: each fills the whole brief so the marketer only has to check it.
  var BRIEF_EXAMPLES = [
    { label: 'Win back lapsed customers', say: 'Win back lapsed customers with free shipping by email and push, $4k', patch: { name: 'Win-back, free shipping', goal: { type: 'reactivation', target: 400 }, budget: 4000, channels: ['email', 'push'], offer: 'freeship', notes: 'Customers who have not ordered in 90 days.' } },
    { label: 'Weekend sale', say: 'Weekend sale by email, text and social, $6k', patch: { name: 'Weekend sale', goal: { type: 'revenue', target: 25000 }, budget: 6000, channels: ['email', 'sms', 'social'], notes: 'Two-day sale across the catalog.' } },
    { label: 'Launch a new product', say: 'Launch the new product to loyal customers by email, social and push, $8k', patch: { name: 'New product launch', goal: { type: 'launch', target: 600 }, budget: 8000, channels: ['email', 'social', 'push'], notes: 'Announce to loyal customers first, then everyone.' } }
  ];
  function briefFromCampaign(c, copyName) {
    var b = c.brief && typeof c.brief === 'object' ? clone(c.brief) : null;
    var base = {
      name: c.name, goal: { type: c.goal.type, target: c.goal.target }, productFocus: c.productFocus || null,
      segmentId: c.segmentId || null, budget: (c.budget && c.budget.total) || 0,
      startDay: dayOf(c.startTick), endDay: dayOf(c.endTick), channels: (c.channels || EMPTY).slice(),
      tone: c.tone || 'practical', offer: c.offer || 'none', notes: typeof c.brief === 'string' ? c.brief : ''
    };
    base.sendKind = (MC.chx && has(MC.chx, 'sendKindOf')) ? MC.chx.sendKindOf(c) : 'oneoff';   /* P9-D */
    base.holdoutPct = fin(c.holdoutPct) ? c.holdoutPct : (MC.cbrief ? MC.cbrief.defaults(getWorld()).holdoutPct : 5);
    base.holdoutReason = c.holdoutReason || '';
    base.rollout = c.rollout && c.rollout.pct ? { pct: c.rollout.pct, hours: c.rollout.hours } : null;
    var out = b ? Object.assign(base, b, { goal: Object.assign({}, base.goal, b.goal || {}) }) : base;
    if (copyName) out.name = (out.name + ' (copy)').slice(0, 80);
    return out;
  }
  function briefKey(b) { try { return JSON.stringify(b); } catch (e) { return String(Math.random()); } }
  function briefErrors(b) {
    var e = {};
    if (!b.name || !String(b.name).trim()) e.name = 'Give the campaign a name.';
    if (!(fin(b.goal && b.goal.target) && b.goal.target > 0)) e.target = 'Set a target above zero.';
    if (!(fin(b.budget) && b.budget >= 0)) e.budget = 'Set a budget of zero or more.';
    if (!fin(b.startDay) || !fin(b.endDay) || b.endDay <= b.startDay) e.dates = 'The end date must come after the start date.';
    if (!b.channels || !b.channels.length) e.channels = 'Pick at least one channel.';
    if (b.sendKind !== 'transactional' && b.sendKind !== 'event' && fin(b.holdoutPct) && Math.round(b.holdoutPct) === 0 && String(b.holdoutReason || '').trim().length < 5) e.holdout = 'No holdout means nothing can show what it added. Say why.';   /* P9-D (CMP-2) */
    return e;
  }

  /* ================================================================
     Card menu (Board)
     ================================================================ */
  function menuItems(c) {
    var out = [];
    if (c.status === 'draft') { out.push({ id: 'plan', label: 'Continue planning' }); out.push({ id: 'schedule', label: 'Schedule' + ELL }); }
    if (c.status === 'scheduled') out.push({ id: 'unschedule', label: 'Move back to draft' });
    if (c.status === 'live') out.push({ id: 'pause', label: 'Pause' });
    if (c.status === 'paused') out.push({ id: 'resume', label: 'Resume' });
    if (c.status === 'live' || c.status === 'paused') out.push({ id: 'end', label: 'End campaign' + ELL });
    out.push({ id: 'dup', label: 'Duplicate brief' });
    var BKm = MC.bulk, wm = getWorld();
    if (BKm && wm && BKm.isArchived(wm, 'campaign', c.id)) out.push({ id: 'restore', label: 'Restore' });
    else if (c.status !== 'live' && c.status !== 'scheduled') out.push({ id: 'archive', label: 'Archive' });
    return out;
  }
  function continuePlanning(c) {
    setBriefStore(briefFromCampaign(c));
    briefOwner.id = c.id;
    planMemo.plan = null; planMemo.key = null; planMemo.accepted = {}; planMemo.edits = {}; planMemo.regen = {};
    setFocus({ mode: 'planner', id: c.id });
  }
  function duplicateBrief(c) {
    var w = getWorld(), b = briefFromCampaign(c, true), t = todayOf(w);
    if (b.startDay <= t) { var len = Math.max(1, b.endDay - b.startDay); b.startDay = t + 2; b.endDay = b.startDay + len; }
    setBriefStore(b);
    briefOwner.id = null;
    planMemo.plan = null; planMemo.key = null; planMemo.accepted = {}; planMemo.edits = {}; planMemo.regen = {};
    setFocus({ mode: 'planner', id: null });
  }
  function runMenu(c, id) {
    if (id === 'plan') { continuePlanning(c); return null; }
    if (id === 'schedule') { setFocus({ mode: 'detail', id: c.id, tab: 'overview', schedule: true }); return null; }
    if (id === 'dup') { duplicateBrief(c); return null; }
    if (['unschedule', 'pause', 'resume', 'end', 'archive', 'restore'].indexOf(id) < 0) return null;
    // the one way every page changes a campaign's state: same sentence, same Undo (MC.commands.campaignControl)
    var r = MC.commands && MC.commands.campaignControl ? MC.commands.campaignControl(id, c.id) : dispatch('campaign/setStatus', { id: c.id, status: { unschedule: 'draft', pause: 'paused', resume: 'live', end: 'completed' }[id] });
    return r.ok ? null : (r.error || r.message || 'That didn’t work.');
  }
  MC.campaignsUi = MC.campaignsUi || {};
  MC.campaignsUi.duplicate = function (id) { var w = getWorld(), c = w && w.campaigns && w.campaigns.byId[id]; if (!c) return false; duplicateBrief(c); return true; };

  function CardMenu(p) {
    var React = R();
    var os = React.useState(false), open = os[0], setOpen = os[1];
    var cs = React.useState(null), confirm = cs[0], setConfirm = cs[1];
    var es = React.useState(null), err = es[0], setErr = es[1];
    var wrap = React.useRef(null), btn = React.useRef(null);
    var c = p.campaign;
    React.useEffect(function () {
      if (!open) return undefined;
      function onDoc(e) { if (wrap.current && !wrap.current.contains(e.target)) { setOpen(false); setConfirm(null); } }
      document.addEventListener('mousedown', onDoc);
      return function () { document.removeEventListener('mousedown', onDoc); };
    }, [open]);
    function close(refocus) { setOpen(false); setConfirm(null); if (refocus && btn.current) btn.current.focus(); }
    function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); close(true); } }
    function pick(it) {
      if (it.id === 'end') { setConfirm('end'); return; }
      var r = runMenu(c, it.id);
      setErr(r);
      close(false);
    }
    var items = menuItems(c);
    var IB = MC.ui && MC.ui.IconButton;
    var mid = 'cmp-card-' + c.id + '-menu';
    return h`<div className="cm-menu-wrap" ref=${wrap} onKeyDown=${onKey}>
      ${IB ? h`<span ref=${btn} className="cm-menu-anchor"><${IB} id=${mid + '-btn'} icon="more" label=${'Actions for ' + c.name} size="sm"
            aria-haspopup="menu" aria-expanded=${open ? 'true' : 'false'} onClick=${function () { setOpen(!open); setConfirm(null); }} /></span>`
        : h`<button type="button" ref=${btn} id=${mid + '-btn'} className="cm-menu-btn" aria-haspopup="menu" aria-expanded=${open ? 'true' : 'false'}
            aria-label=${'Actions for ' + c.name} onClick=${function () { setOpen(!open); }}>${ELL}</button>`}
      ${open ? h`<div className="cm-menu" role=${confirm ? 'group' : 'menu'} id=${mid} aria-label=${'Actions for ' + c.name}>
        ${confirm === 'end' ? h`<div className="cm-menu-confirm">
            <p>End “${c.name}” now? Sends and ad spend stop today.</p>
            <div className="cm-row">
              <${Btn} kind="danger" size="sm" id=${mid + '-end-yes'} onClick=${function () { var r = runMenu(c, 'end'); setErr(r); close(true); }}>End campaign<//>
              <${Btn} kind="ghost" size="sm" onClick=${function () { setConfirm(null); }}>Keep running<//>
            </div>
          </div>`
          : items.map(function (it, i) {
            return h`<button key=${it.id} type="button" role="menuitem" id=${mid + '-' + it.id} className="cm-menu-item"
              autoFocus=${i === 0} onClick=${function () { pick(it); }}>${it.label}</button>`;
          })}
      </div>` : null}
      ${err ? h`<p className="cm-msg is-crit cm-menu-err" role="alert">${err}</p>` : null}
    </div>`;
  }

  /* ================================================================
     Board
     ================================================================ */
  var COLUMNS = [
    { id: 'draft', label: 'Draft', match: ['draft'] },
    { id: 'scheduled', label: 'Scheduled', match: ['scheduled'] },
    { id: 'live', label: 'Live', match: ['live', 'paused'] },
    { id: 'completed', label: 'Completed', match: ['completed'] }
  ];

  function selRows(w) { return call('campaignRows', w) || EMPTY; }
  function selCampaigns(w) { return w.campaigns || null; }
  function selTick(w) { return w.meta ? w.meta.tick : 0; }
  function selPlannerProposals(w) {
    var list = call('openProposals', w) || EMPTY;
    var out = list.filter(function (p) { return p.agentId === 'planner'; });
    return out.length ? out : EMPTY;
  }

  function BoardCard(p) {
    var r = p.row, c = p.campaign, tick = p.tick;
    var g = r.goal || {};
    var ph = c && r.status === 'live' ? programHealth(MC.store.getState(), c) : null;
    var out = ph || outlookOf(g, r.status);
    var pill = r.status === 'paused' ? { tone: 'warn', label: 'Paused' } : out;
    var showPill = r.status !== 'draft' && r.status !== 'scheduled';
    var aId = c ? agentIdOf(c.updatedBy) : null;
    var agentLine = r.agentChanges24h > 0
      ? plural(r.agentChanges24h, 'agent change', 'agent changes') + ' today'
      : null;
    var agentTitle = aId && c ? 'Last changed by ' + agentName(aId) + ', ' + rel(c.updatedTick, tick) : agentLine;
    var started = r.status === 'live' || r.status === 'paused' || r.status === 'completed';
    var share = null; try { share = started && MC.metrics && MC.metrics.goalShare ? MC.metrics.goalShare(MC.store.getState(), r.id) : null; } catch (e) { share = null; }   // round 5: why the campaign's target is not the goal's
    var max = Math.max(g.target || 0, g.value || 0) || 1;
    var Thumb = ui('CampaignThumb'), CI = ui('ChannelIcons'), SD = ui('StatusDot');
    var dot = r.status === 'completed' ? 'done' : r.status === 'paused' || (started && (out.tone === 'crit' || out.tone === 'warn') && r.status === 'live') ? 'ask' : r.status === 'draft' ? 'idle' : 'live';
    var dotLabel = dot === 'done' ? 'Done' : dot === 'ask' ? (r.status === 'paused' ? 'Paused' : out.label) : dot === 'idle' ? 'Draft' : (r.status === 'scheduled' ? 'Scheduled' : 'Live');
    var meterTone = r.status === 'completed' ? 'good' : out.tone === 'crit' ? 'crit' : out.tone === 'warn' ? 'warn' : 'agent';
    return h`<li className="cm-card cm-card--route" id=${'cmp-card-' + r.id} title=${r.status === 'live' && c ? (nextSendText(c, tick) || '') : null}>
      <div className="cm-card-row">
        ${Thumb ? h`<${Thumb} id=${r.id} />` : null}
        <div className="cm-card-body">
          <div className="cm-card-top">
            <${SD} tone=${dot} label=${dotLabel} />
            <button type="button" className="cm-card-name" onClick=${function () { openDetail(r.id); }}>${r.name}</button>
            ${c ? h`<${CardMenu} campaign=${c} />` : null}
          </div>
          <p className="cm-card-meta num">${dateRange(r.startTick, r.endTick, r.id)}</p>
        </div>
      </div>
      ${started ? h`<div className="cm-card-goal">
          <div className="cm-card-goal-row">
            <span className="num cm-card-big">${ph ? ph.text : goalText(g)}</span>
            ${showPill ? h`<${Pill} tone=${pill.tone} size="sm">${pill.label}<//>` : null}
          </div>
          ${share ? h`<p className="cm-card-share cm-muted cm-small">${share.text}</p>` : null}
          ${ph ? null : h`<${Meter} value=${g.value} max=${max} goal=${g.target} tone=${meterTone}
            label=${goalText(g) + ' goal progress'} />`}
        </div>`
        : h`<p className="cm-card-goal-plan num">${goalFmt(g.type, g.target, true)}${g.type === 'revenue' ? ' goal' : ' ' + (GOAL_NOUN[g.type] || '')}${MID}${money(r.budget, true)} budget</p>`}
      ${!started && c && (r.status === 'draft' || r.status === 'scheduled') ? h`<${Forecast} campaign=${c} compact=${true} />` : null}
      <div className="cm-card-foot">
        ${CI ? h`<${CI} channels=${r.channels} />` : h`<span className="cm-card-ch">${chList(r.channels)}</span>`}
        ${r.status === 'live' || r.status === 'paused' ? h`<${Spark} values=${r.spark14} label=${r.name + ', last 14 days'} />` : null}
        ${agentLine ? h`<${AgentNote} text=${agentLine} title=${agentTitle} />` : null}
      </div>
    </li>`;
  }

  function PlannerSuggestion(p) {
    var pr = p.proposal;
    return h`<li className="cm-suggest">
      <${AgentNote} text="Suggested by Campaign Manager" />
      <p className="cm-suggest-title">${pr.title}</p>
      ${pr.rationale ? h`<p className="cm-suggest-why">${pr.rationale}</p>` : null}
      <${Link} onClick=${openApprovals}>Review in the inbox<//>
    </li>`;
  }

  function ProgramCard(p) {
    var r = p.row, c = p.campaign, tick = p.tick, pr = c.program || EMPTY_OBJ;
    var g = r.goal || {};
    var live = r.status === 'live';
    return h`<li className="cm-card cm-program" id=${'cmp-card-' + r.id}>
      <div className="cm-card-top">
        <button type="button" className="cm-card-name" onClick=${function () { openDetail(r.id); }}>${r.name}</button>
        <${CardMenu} campaign=${c} />
      </div>
      <p className="cm-card-meta">Always on${MID}no end date${MID}${chList(r.channels)}</p>
      <dl className="cm-program-facts">
        <div><dt>Trigger</dt><dd>${MC.programs ? MC.programs.describe(pr).trigger : DASH}</dd></div>
        <div><dt>Exit</dt><dd>${MC.programs ? MC.programs.describe(pr).exit : DASH}</dd></div>
        <div><dt>Re-entry</dt><dd>${MC.programs ? MC.programs.describe(pr).reentry : DASH}</dd></div>
      </dl>
      ${live ? h`<p className="cm-card-next">${nextSendText(c, tick) || 'No more sends scheduled'}</p>` : null}
      <div className="cm-card-foot">
        <span className="cm-muted num">${goalText(g)}</span>
        ${r.status !== 'live' ? h`<${Status} status=${r.status} />` : null}
      </div>
    </li>`;
  }

  function Board() {
    var rows = useSel(selRows) || EMPTY;
    var campaigns = useSel(selCampaigns);
    var tick = useSel(selTick) || 0;
    var suggestions = useSel(selPlannerProposals) || EMPTY;
    var segments = useSel(function (w) { return w.segments; });
    var guardPct = useSel(function (w) { return w.guardrails ? w.guardrails.holdoutPct : null; });
    var byId = (campaigns && campaigns.byId) || EMPTY_OBJ;
    var segById = (segments && segments.byId) || EMPTY_OBJ;
    function segCount(c) { var s = c && segById[c.segmentId]; return s ? s.count : null; }
    function isProgram(r) { var c = byId[r.id]; return !!(c && c.program); }
    // A running always-on program is live: it sits in the Live column so the board matches "N campaigns running".
    var dated = rows.filter(function (r) { return !isProgram(r) || r.status === 'live'; });
    var programs = rows.filter(function (r) { return isProgram(r) && r.status !== 'completed' && r.status !== 'live'; });
    return h`<div className="cm-board-wrap">
      <div className="cm-board" role="list" aria-label="Campaigns by status">
      ${COLUMNS.map(function (col) {
        var list = dated.filter(function (r) { return col.match.indexOf(r.status) >= 0; });
        var sug = col.id === 'draft' ? suggestions : EMPTY;
        return h`<section key=${col.id} className="cm-col" role="listitem" aria-labelledby=${'cmp-col-' + col.id}>
          <h2 className="cm-col-title" id=${'cmp-col-' + col.id}>${col.label} <span className="cm-count num">${list.length}</span></h2>
          <ul className="cm-cards">
            ${list.map(function (r) { return h`<${BoardCard} key=${r.id} row=${r} campaign=${byId[r.id]} tick=${tick} segCount=${segCount(byId[r.id])} guardPct=${guardPct} />`; })}
            ${sug.map(function (pr) { return h`<${PlannerSuggestion} key=${pr.id} proposal=${pr} />`; })}
          </ul>
          ${!list.length && !sug.length ? h`<p className="cm-col-empty">${col.id === 'draft' ? 'No drafts. Plan a campaign to start one.' : 'No campaigns ' + (col.id === 'scheduled' ? 'scheduled.' : col.id === 'live' ? 'live right now.' : 'completed yet.')}</p>` : null}
        </section>`;
      })}
      </div>
      ${programs.length ? h`<section className="cm-programs" aria-labelledby="cmp-programs-title">
          <h2 className="cm-col-title" id="cmp-programs-title">Always-on <span className="cm-count num">${programs.length}</span></h2>
          <p className="cm-muted cm-small">Programs that run all the time. Each person enters when the trigger fires, so there is no end date.</p>
          <ul className="cm-cards cm-program-grid">
            ${programs.map(function (r) { return h`<${ProgramCard} key=${r.id} row=${r} campaign=${byId[r.id]} tick=${tick} segCount=${segCount(byId[r.id])} guardPct=${guardPct} />`; })}
          </ul>
        </section>` : null}
    </div>`;
  }

  /* ================================================================
     List
     ================================================================ */
  function ListMode() {
    var allRows = useSel(selRows) || EMPTY;
    var DT = MC.ui && MC.ui.DataTable;
    /* Phase 7 N4 bulk: pick several campaigns, pause / resume / archive / tag them, one undo for the batch (js/core/bulk.js) */
    var BK = MC.bulk, bkw = useSel(function (w) { return w.bulk; }), bsel = BK ? BK.useSelection('campaign') : null, bshow = BK ? BK.useShowArchived('campaign') : [false, function () {}];
    var bworld = MC.store.getState();
    var rows = BK ? allRows.filter(function (r) { return BK.visible(bworld, 'campaign', r.id, bshow[0]); }) : allRows;
    var STATUS_RANK = { live: 0, paused: 1, scheduled: 2, draft: 3, completed: 4 };
    var cols = [
      { key: 'name', label: 'Campaign', sort: true, render: function (r) { return h`<span className="cm-strong">${r.name}</span>`; } },
      { key: 'status', label: 'Status', sort: true, sortValue: function (r) { return STATUS_RANK[r.status]; }, render: function (r) { return h`<${Status} status=${r.status} />`; } },
      { key: 'startTick', label: 'Dates', sort: true, render: function (r) { return h`<span className="num cm-nowrap">${dateRange(r.startTick, r.endTick, r.id)}</span>`; } },
      { key: 'channels', label: 'Channels', render: function (r) { return h`<span className="cm-muted">${chList(r.channels)}</span>`; } },
      { key: 'goal', label: 'Goal progress', sort: true, sortValue: function (r) { return r.goal && r.goal.target ? r.goal.value / r.goal.target : 0; },
        render: function (r) { return h`<span className="num">${goalText(r.goal)}</span>`; } },
      { key: 'spend', label: 'Spend', align: 'right', sort: true, render: function (r) { return h`<span className="num">${money(r.spend, true)} / ${money(r.budget, true)}</span>`; } },
      { key: 'tags', label: 'Tags', render: function (r) { var T = MC.ui.BulkTags; return BK && T ? h`<${T} tags=${BK.labelsOf(bworld, 'campaign', r.id)} />` : null; } },
      { key: 'agentChanges24h', label: 'Agent changes, 24h', align: 'right', sort: true,
        render: function (r) { return r.agentChanges24h > 0 ? h`<${AgentNote} text=${String(r.agentChanges24h)} title=${plural(r.agentChanges24h, 'agent change', 'agent changes') + ' in the last day'} />` : h`<span className="cm-muted num">0</span>`; } }
    ];
    /* Phase 6 M5: saved views (search, filters, sort, columns), CSV with a field picker, and a link that restores them */
    var VS = MC.savedViews, vst = VS ? VS.useViewState('campaigns') : [null, null], vs = vst[0], setVs = vst[1];
    var rv = R().useState(0), rev = rv[0], setRev = rv[1];
    var spec = VS ? { list: 'campaigns', columns: cols.map(function (c) { return c.key; }), fields: [
      { key: 'name', label: 'Campaign', get: function (r) { return r.name; } },
      { key: 'status', label: 'Status', get: function (r) { return r.status; }, filter: [['live', 'Live'], ['paused', 'Paused'], ['scheduled', 'Scheduled'], ['draft', 'Draft'], ['completed', 'Completed']] },
      { key: 'startTick', label: 'Starts', num: true, get: function (r) { return r.startTick; } },
      { key: 'channels', label: 'Channels', get: function (r) { return r.channels || []; }, filter: MC.CH.ALL.map(function (ch) { return [ch, MC.CH.LABEL[ch]]; }) },
      { key: 'goal', label: 'Goal progress', num: true, get: function (r) { return r.goal && r.goal.target ? Math.round(r.goal.value / r.goal.target * 1000) / 1000 : null; } },
      { key: 'spend', label: 'Spend', num: true, get: function (r) { return r.spend; } },
      { key: 'budget', label: 'Budget', num: true, get: function (r) { return r.budget; } },
      { key: 'agentChanges24h', label: 'Agent changes, 24h', num: true, get: function (r) { return r.agentChanges24h; } },
      { key: 'tags', label: 'Tags', get: function (r) { return BK ? BK.labelsOf(bworld, 'campaign', r.id) : []; }, filter: true }
    ], searchKeys: ['name'] } : null;
    var shown = VS ? VS.apply(rows, spec, vs) : rows;
    if (VS && vs.cols) cols = cols.filter(function (c) { return vs.cols.indexOf(c.key) >= 0; });
    var bar = VS ? h`<${VS.Bar} list="campaigns" spec=${spec} rows=${rows} shown=${shown} state=${vs} label="campaigns" onState=${function (n) { setVs(n); setRev(rev + 1); }} />` : null;
    if (!DT) {
      return h`<ul className="cm-plain-list">${rows.map(function (r) {
        return h`<li key=${r.id}><${Link} onClick=${function () { openDetail(r.id); }}>${r.name}<//> <span className="cm-muted">${r.status}</span></li>`;
      })}</ul>`;
    }
    var BBar = MC.ui && MC.ui.BulkBar;
    return h`<div className="cm-list">
      ${bar}
      ${BK && BBar ? h`<label className="bk-showarch"><input type="checkbox" id="cmp-show-archived" checked=${bshow[0]} onChange=${function (e) { bshow[1](e.target.checked); }} /> Show archived${BK.archivedCount(bworld, 'campaign') ? ' (' + BK.archivedCount(bworld, 'campaign') + ')' : ''}</label>
        <${BBar} kind="campaign" ids=${bsel.ids} onClear=${bsel.clear} />` : null}
      ${bsel && MC.views.CampaignBulkEdit && bsel.ids.length ? h`<${MC.views.CampaignBulkEdit} ids=${bsel.ids} onDone=${bsel.clear} />` : null}   ${/* P7B-W2: dates, budget and tags */ ''}
      <div className="k-scroll-x"><${DT} key=${'cmp-' + rev} id="cmp-table" columns=${cols} rows=${shown} rowKey="id" label="All campaigns"
        selection=${bsel ? { keys: bsel.ids, noun: 'campaigns', name: function (r) { return r.name; }, onToggle: bsel.toggle, onAll: function (on, ids) { bsel.set(ids, on); } } : null}
        onRowClick=${function (r) { openDetail(r.id); }} freezeOrderWhileFocused=${true} initialSort=${vs ? vs.sort : null} onSortChange=${vs ? function (so) { setVs(Object.assign({}, vs, { sort: so })); } : null}
        empty=${rows.length && !shown.length ? 'No campaign matches this view.' : 'No campaigns yet.'} /></div>
    </div>`;
  }

  /* ================================================================
     Calendar
     ================================================================ */
  var STATUS_WORD = { draft: 'Draft', scheduled: 'Scheduled', live: 'Live', paused: 'Paused', completed: 'Completed' };
  function CalendarMode() {
    if (MC.views.CampaignCalendar) return h`<${MC.views.CampaignCalendar} />`;   /* P7B-W2: week / month / quarter, swimlanes, conflicts before a move */
    var rows = useSel(selRows) || EMPTY;
    var tick = useSel(selTick) || 0;
    var campaigns = useSel(selCampaigns);
    var byId = (campaigns && campaigns.byId) || EMPTY_OBJ;
    var t = dayOf(tick), from = t - 7, to = t + 31;
    var n = Math.max(1, to - from);
    var events = ((MC.time && MC.time.EVENTS) || EMPTY).filter(function (ev) { return ev.day >= from && ev.day < to; });
    function col(day) { return Math.min(n, Math.max(0, day - from)) + 2; } // grid column, 1 is the label column
    var days = [];
    for (var i = 0; i < n; i++) days.push(from + i);
    var peakRows = Math.max(1, events.length);
    var rowOff = 3 + peakRows; // header + month row, then peak lane rows
    var bars = rows.map(function (r, k) {
      var c = byId[r.id], open = !!(c && c.program);
      var s0 = dayOf(r.startTick), e0 = open ? to - 1 : lastDayOf(r.endTick);
      var visible = e0 >= from && s0 < to;
      var range = open ? 'From ' + dayShort(s0) + ', no end date' : dateRange(r.startTick, r.endTick);
      var word = STATUS_WORD[r.status] || r.status;
      return { r: r, k: k, visible: visible, s0: s0, e0: e0, open: open, range: range, word: word, before: e0 < from };
    });
    function vis(b) { return Math.min(b.e0, to - 1) - Math.max(b.s0, from); }
    var style = { gridTemplateColumns: 'var(--cal-label) repeat(' + n + ', var(--cal-day))' };
    return h`<div className="cm-calendar">
      <p className="cm-muted cm-small">${dayLabel(from)} to ${dayLabel(to - 1)}. Select a bar to open the campaign.</p>
      <div className="cm-cal-scroll k-scroll-x">
        <div className="cm-cal-grid" style=${style} role="group" aria-label="Campaign calendar">
          <div className="cm-cal-corner" style=${{ gridRow: 1 }}></div>
          ${days.map(function (d, j) {
            var first = j === 0 || /\s1$/.test(dayShort(d));
            return h`<div key=${d} className=${cx('cm-cal-day num', d === t && 'is-today', ((d % 7) + 7) % 7 === 0 || ((d % 7) + 7) % 7 === 1 ? 'is-wkend' : '')} style=${{ gridColumn: j + 2, gridRow: 1 }}
              title=${dayLabel(d)}>${first ? h`<span className="cm-cal-mon">${dayShort(d).split(' ')[0]}</span>` : null}${(dayShort(d).match(/(\d+)$/) || [, ''])[1]}</div>`;
          })}
          <div className="cm-cal-rowlabel cm-cal-peaklabel" style=${{ gridRow: '2 / ' + (2 + peakRows) }}>Peak events</div>
          ${events.map(function (ev, k) {
            return h`<div key=${ev.label} className="cm-cal-peak" style=${{ gridColumn: col(ev.day) + ' / span 1', gridRow: 2 + k }} title=${ev.label + ', ' + dayLabel(ev.day)}>
              <span className="cm-cal-peakdot"></span><span className="cm-cal-peaktext">${ev.label}, ${dayShort(ev.day)}</span>
            </div>`;
          })}
          ${!events.length ? h`<div className="cm-cal-peak cm-muted" style=${{ gridColumn: '2 / span ' + n, gridRow: 2 }}><span className="cm-cal-peaktext">No peak events in this window.</span></div>` : null}
          ${events.map(function (ev) {
            return h`<div key=${'band-' + ev.label} className="cm-cal-band" aria-hidden="true" style=${{ gridColumn: col(ev.day) + ' / span 1', gridRow: (2 + peakRows) + ' / span ' + (bars.length + 1) }}></div>`;
          })}
          ${t >= from && t < to ? h`<div className="cm-cal-now" aria-hidden="true" style=${{ gridColumn: col(t) + ' / span 1', gridRow: '2 / span ' + (peakRows + bars.length + 1) }}></div>` : null}
          <div className="cm-cal-laneend" aria-hidden="true" style=${{ gridRow: 1 + peakRows }}></div>
          ${bars.map(function (b) {
            var row = 2 + peakRows + b.k;
            var label = b.r.name + ', ' + b.word.toLowerCase() + ', ' + b.range;
            return h`<${R().Fragment} key=${b.r.id}><div className="cm-cal-rowline" aria-hidden="true" style=${{ gridRow: row }}></div><div className="cm-cal-rowlabel" style=${{ gridRow: row }}>
              <button type="button" className="cm-cal-name" onClick=${function () { openDetail(b.r.id); }}>${b.r.name}</button>
            </div>
            ${b.visible ? h`<button type="button" className=${cx('cm-cal-bar', 'is-' + b.r.status, b.open && 'is-open')} aria-label=${label} title=${label}
                style=${{ gridColumn: col(b.s0) + ' / ' + (col(b.e0) + 1), gridRow: row }} onClick=${function () { openDetail(b.r.id); }}>
                <span className="cm-cal-bartext">${vis(b) >= 8 ? b.word + MID + b.range : vis(b) >= 3 ? b.word : ''}</span></button>`
              : h`<span className="cm-cal-off cm-muted" style=${{ gridColumn: '2 / span ' + n, gridRow: row }}>${b.before ? 'Ended ' + dayShort(b.e0) : 'Starts ' + dayShort(b.s0)}</span>`}<//>`;
          })}
        </div>
      </div>
    </div>`;
  }

  /* ================================================================
     Campaign detail
     ================================================================ */
  var WRAP_TAB = { id: 'wrap', label: 'Wrap report' };
  var READY_TAB = { id: 'readiness', label: 'Readiness' };
  var READY_HELP = {
    test: 'Sends every message in this campaign to the seed list: 5 internal addresses.',
    links: 'Every link opens the right page and carries its campaign tags.',
    legal: 'Offer terms, claims and unsubscribe wording have been read by legal.',
    consent: 'Everyone in the audience has agreed to hear from you on these channels.',
    creative: 'Every variant has been approved in Content Studio.'
  };
  function usePersona() { return MC.hooks.useUi(function (s) { return s.persona || 'admin'; }) || 'admin'; }
  function personaName(id) { try { return MC.catalog.personaName(id); } catch (e) { return String(id || ''); } }
  function canDo(who, perm) { try { return MC.catalog.can(who, perm); } catch (e) { return true; } }
  var READY_PERM = { test: 'check', links: 'check', legal: 'legal', consent: 'check', creative: 'copy' };
  function readyState(c) {
    var items = (MC.catalog && MC.catalog.READY_ITEMS) || EMPTY, r = c.readiness || EMPTY_OBJ;
    var done = items.filter(function (k) { return r[k] && r[k].done; });
    return { items: items, done: done.length, total: items.length, all: done.length === items.length, r: r };
  }
  /* ---------------- Launch checks: agents run them, you see the exceptions (Phase 4, lane D) ---------------- */
  function useChecks(c) {
    var key = useSel(R().useCallback(function (w) { return { v: w.variants, s: w.segments, c: w.campaigns }; }, []), MC.util && MC.util.shallowEqual);
    return R().useMemo(function () {
      var w = getWorld();
      if (!w || !MC.launch || !has(MC.launch, 'checks')) return null;
      try { return { checks: MC.launch.checks(w, c), pending: MC.launch.pending(w, c) }; } catch (e) { return null; }
    }, [c, key]);
  }
  function fcEq(a, b) { return JSON.stringify(a && [a.ok, a.lo, a.hi, a.n, a.size, a.chance, a.text]) === JSON.stringify(b && [b.ok, b.lo, b.hi, b.n, b.size, b.chance, b.text]); }
  function useForecast(c) {
    return useSel(R().useCallback(function (w) { var cc = w.campaigns.byId[c.id]; return cc && MC.launch && has(MC.launch, 'forecast') ? MC.launch.forecast(w, cc) : null; }, [c.id]), fcEq) || null;
  }
  // "Expected $12k to $25k": one line for cards, the sentence and its basis in the dialog and overview.
  function Forecast(p) {
    var f = useForecast(p.campaign), Details = MC.ui && MC.ui.Details;
    if (!f) return null;
    if (p.compact) return f.ok ? h`<p className="cm-card-fc num" id=${'cmp-fc-' + p.campaign.id}>Expected ${money(f.lo, true)} to ${money(f.hi, true)}</p>` : null;
    return h`<div className="cm-forecast" id=${p.id || 'cmp-forecast'}>
      <p className="cm-forecast-line num"><strong>${f.ok ? 'Expected ' + money(f.lo, true) + ' to ' + money(f.hi, true) : 'No forecast yet'}</strong></p>
      <p className="cm-muted cm-small">${f.ok ? f.text.replace(/^Expected [^ ]+ to [^ ]+ in revenue /, 'In revenue ') : f.text}${f.ok && fin(f.chance) ? ' About ' + pct(f.chance, 0) + ' chance of reaching the ' + money(f.target, true) + ' goal.' : ''}</p>
      ${f.ok && Details ? h`<${Details} id=${(p.id || 'cmp-forecast') + '-why'} summary="How this was worked out"><p className="cm-small">${f.why}</p></${Details}>` : null}
    </div>`;
  }

  function checkWho(st, tick) {
    var aid = agentIdOf(st.by);
    return (aid ? agentName(aid) : personaName(st.by)) + ', ' + rel(st.tick, tick);
  }
  function ReadinessTab(p) {
    var c = p.campaign, tick = p.tick;
    var who = usePersona();
    var es = R().useState(null), err = es[0], setErr = es[1];
    var info = useChecks(c);
    var rs = readyState(c);
    var locked = c.status !== 'draft';
    var pend = info ? info.pending.length : 0;
    /* P9-D (N-15): a new draft is not checked just because someone looked at it. It says "Ready to run" and the agents run the checks when
       you ask for them here or when you ask to schedule it (the schedule panel runs them first). */
    function runNow() { var r = dispatch('launch/runChecks', { id: c.id }); setErr(r.ok ? null : (r.error || 'That didn’t work.')); }
    function run(payload) { var r = dispatch('campaign/setReadiness', Object.assign({ id: c.id }, payload)); setErr(r.ok ? null : (r.error || 'That didn’t work.')); }
    function act(type, payload) { var r = dispatch(type, payload); setErr(r.ok ? null : (r.error || 'That didn’t work.')); }
    function approveAll(ids) { ids.forEach(function (id) { var r = dispatch('variant/setReview', { id: id, review: 'approved' }); if (!r.ok) setErr(r.error); }); }
    var byItem = {};
    ((info && info.checks) || EMPTY).forEach(function (x) { byItem[x.item] = x; });
    var exc = rs.items.filter(function (k) { var x = byItem[k], st = rs.r[k] || EMPTY_OBJ; return !st.done && x && (x.status === 'exception' || x.status === 'waiting'); }).length;
    var byAgents = rs.items.filter(function (k) { var st = rs.r[k] || EMPTY_OBJ; return st.done && agentIdOf(st.by); }).length;
    var sum = rs.all ? 'Every check is done. This campaign is ready to schedule.'
      : exc ? plural(exc, 'check needs', 'checks need') + ' you. ' + (byAgents ? 'Agents have done ' + byAgents + ' of ' + rs.total + '.' : '')
      : pend && !locked ? plural(pend, 'check is', 'checks are') + ' ready to run. The Campaign Manager runs them when you schedule, or now.' : 'Nothing is waiting on the agents.';
    return h`<div className="cm-ready">
      <p className="cm-ready-sum" id="cmp-ready-sum"><strong>${rs.done} of ${rs.total}</strong> checks done. ${sum}</p>
      ${pend && !locked ? h`<div className="cm-row"><${Btn} kind="primary" id="cmp-ready-run" onClick=${runNow}>Run the checks<//></div>` : null}
      <${Msg} text=${err} tone="crit" />
      <ul className="cm-ready-list">${rs.items.map(function (k) {
        var st = rs.r[k] || EMPTY_OBJ, x = byItem[k] || null, ok = canDo(who, READY_PERM[k]);
        var state = st.done ? 'done' : (x && x.status === 'exception') ? 'exception' : (x && x.status === 'waiting') ? 'waiting' : (x && x.status === 'manual') ? 'manual' : (x && x.status === 'pass' && !locked) ? 'ready' : 'checking';
        var fix = x && x.fix;
        var evidence = st.done ? (st.evidence || (k === 'test' && st.note) || st.note || '') : '';
        return h`<li key=${k} className=${cx('cm-ready-row', 'is-' + state)} id=${'cmp-ready-row-' + k}>
          <div className="cm-ready-main">
            <p className="cm-ready-title"><span className=${cx('cm-ready-mark', st.done && 'is-done', state === 'exception' && 'is-exception')} aria-hidden="true"></span>${MC.catalog.READY_LABEL[k]}</p>
            <p className="cm-muted cm-small">${READY_HELP[k]}</p>
            ${st.done ? h`<p className="cm-small">${evidence ? evidence + ' ' : ''}<span className="cm-muted">${checkWho(st, tick)}.</span></p>`
              : state === 'exception' || state === 'waiting' ? h`<p className="cm-small cm-ready-exc" role="status">${x.detail}</p>`
              : state === 'manual' ? h`<p className="cm-muted cm-small">${x.detail}</p>`
              : state === 'ready' ? h`<p className="cm-small" id=${'cmp-ready-state-' + k}>Ready to run.</p>`
              : h`<p className="cm-muted cm-small">Not checked.</p>`}
            ${state === 'waiting' ? h`<p className="cm-muted cm-small">Sent to Legal ${rel(fix.tick, tick)}. It is ticked when they approve.</p>` : null}
          </div>
          <div className="cm-ready-act">
            ${state === 'exception' && fix && fix.kind === 'review' ? h`<${Btn} kind="secondary" size="sm" id="cmp-ready-review" disabled=${locked} onClick=${function () { act('launch/requestReview', { id: c.id }); }}>Send to Legal<//>` : null}
            ${state === 'exception' && fix && fix.kind === 'approve' ? h`<${Btn} kind="secondary" size="sm" id="cmp-ready-approve" disabled=${locked || !ok} onClick=${function () { approveAll(fix.ids); }}>Approve ${fix.ids.length === 1 ? 'it' : 'these ' + fix.ids.length}<//>` : null}
            ${state === 'exception' && fix && (fix.kind === 'open-content' || fix.kind === 'links') ? h`<${Btn} kind="secondary" size="sm" onClick=${function () { go('content'); }}>Open content<//>` : null}
            ${state === 'exception' && fix && fix.kind === 'audience' ? h`<${Btn} kind="secondary" size="sm" onClick=${function () { setFocus({ tab: 'audience' }); }}>Change audience<//>` : null}
            ${state === 'waiting' ? h`<${Btn} kind="primary" size="sm" id="cmp-ready-legal" disabled=${locked || !canDo(who, 'legal')} onClick=${function () { run({ item: k, done: true, note: 'Approved after review' }); }}>Approve as Legal<//>` : null}
            ${state === 'manual' && k === 'test' ? h`<${Btn} kind="secondary" size="sm" id="cmp-ready-send-test" disabled=${locked || !ok} onClick=${function () { run({ item: 'test', done: true, send: true }); }}>Send test<//>` : null}
            ${state === 'manual' && k !== 'test' ? h`<${Btn} kind="secondary" size="sm" id=${'cmp-ready-' + k} disabled=${locked || !ok} onClick=${function () { run({ item: k, done: true }); }}>Mark done<//>` : null}
            ${st.done && !locked ? h`<${Btn} kind="ghost" size="sm" id=${'cmp-ready-reopen-' + k} disabled=${!ok} onClick=${function () { run({ item: k, done: false }); }}>Reopen<//>` : null}
          </div>
          ${!ok && state !== 'done' && state !== 'checking' ? h`<p className="cm-muted cm-small cm-ready-role">Your role can’t sign this off.</p>` : null}
        </li>`;
      })}</ul>
      ${/* P8-B: "Links and tracking" moved here from the landing pages tab (js/views/landing.js) */ MC.views.linksAndTracking && MC.ui && MC.ui.Details ? h`<${MC.ui.Details} id="cmp-links" summary="Links and tracking"><${MC.views.linksAndTracking} campaignId=${c.id} /><//>` : null}
    </div>`;
  }
  var DETAIL_TABS = [
    /* P8-F: seven tabs became five. Content sits under the journey, and Set-up, channels and limits sit under Budget; the old tab ids still open the right place. */
    { id: 'overview', label: 'Overview' }, { id: 'journey', label: 'Journey and content' },
    { id: 'audience', label: 'Audience' }, { id: 'budget', label: 'Budget and limits' }, { id: 'activity', label: 'Activity' }
  ];
  var TAB_ALIAS = { content: 'journey', setup: 'budget', channels: 'budget' };

  function useCampaign(id) {
    var sel = R().useCallback(function (w) { return w.campaigns && w.campaigns.byId ? w.campaigns.byId[id] || null : null; }, [id]);
    return useSel(sel);
  }
  // Goal and pacing come from campaignStats; revenue, spend, sends and orders come from MC.metrics.campaign (one definition).
  function useStats(id) {
    var sel = R().useCallback(function (w) { return call('campaignStats', w, id); }, [id]);
    var st = useSel(sel);
    var msel = R().useCallback(function (w) { return MC.metrics && MC.metrics.campaign ? MC.metrics.campaign(w, id) : null; }, [id]);
    var mc = useSel(msel);
    return R().useMemo(function () {
      return st && mc ? Object.assign({}, st, { revenue: mc.revenue, cost: mc.cost, roas: mc.roas, conv: mc.conversions, sends: mc.sent, reached: mc.reached }) : st;
    }, [st, mc]);
  }

  /* ---------------- Collisions, lift, pacing, message load (selectors from the Metrics lane) ---------------- */
  function useCollisions(cid) {
    var sel = R().useCallback(function (w) { return hasSel('collisions') && cid ? call('collisions', w, cid) : null; }, [cid]);
    var list = useSel(sel);
    return Array.isArray(list) ? list : EMPTY;
  }
  function collisionText(x) {
    var days = fin(x.fromDay) && fin(x.toDay) ? ', ' + (x.fromDay === x.toDay ? dayShort(x.fromDay) : dayShort(x.fromDay) + ' – ' + dayShort(x.toDay)) : '';
    return 'Shares ' + pctUnits(x.overlapPct, 0) + ' of its audience with ' + (x.otherName || 'another campaign') + ' on ' + chLabel(x.channel) + days;
  }
  function Collisions(p) {
    var React = R();
    var list = useCollisions(p.campaignId);
    var es = React.useState(null), err = es[0], setErr = es[1];
    if (!list.length) return null;
    var w = getWorld(), c = w && w.campaigns.byId[p.campaignId];
    var early = !!c && (c.status === 'draft' || c.status === 'scheduled');
    var seen = {}, fixes = [];
    list.forEach(function (x) {
      if (!c || !x.otherId || seen[x.otherId]) return;
      seen[x.otherId] = true;
      var o = w.campaigns.byId[x.otherId], seg = o && o.segmentId && w.segments.byId[o.segmentId];
      if (!o || !early) return;
      var newStart = (Math.floor((o.endTick - 1) / 24) + 1) * 24;   // the morning after the other campaign's last day
      if (newStart > c.startTick && newStart < c.endTick - 24) {
        fixes.push({ key: 'st-' + o.id, label: 'Start after ' + o.name + ' ends (' + dayLabel(dayOf(newStart)) + ')',
          run: function () { return dispatch('campaign/update', { id: c.id, patch: { startTick: newStart } }); } });
      }
      if (seg && seg.id !== c.segmentId && (c.suppress || EMPTY).indexOf(seg.id) < 0) {
        fixes.push({ key: 'ex-' + o.id, label: 'Exclude ' + seg.name + ' (the ' + o.name + ' audience)',
          run: function () { return dispatch('campaign/suppress', { id: c.id, segmentId: seg.id, on: true }); } });
      }
    });
    return h`<div className="cm-collide" role="status" id=${p.id || 'cmp-collisions'}>
      <p className="cm-collide-title">${list.length === 1 ? 'This overlaps another campaign' : 'This overlaps ' + list.length + ' other campaigns'}</p>
      <ul className="cm-collide-list">${list.map(function (x, i) { return h`<li key=${(x.otherId || i) + ':' + x.channel}>${collisionText(x)}</li>`; })}</ul>
      <p className="cm-muted cm-small">People in both get two messages close together. Stagger the dates or exclude the shared audience.</p>
      ${fixes.length ? h`<div className="cm-row cm-collide-fixes">${fixes.map(function (f) {
        return h`<${Btn} key=${f.key} kind="secondary" size="sm" id=${'cmp-fix-' + f.key} onClick=${function () { var r = f.run(); setErr(r && r.ok ? null : ((r && r.error) || 'That didn’t work.')); }}>${f.label}<//>`;
      })}</div>` : null}
      ${err ? h`<${Msg} text=${err} tone="crit" />` : null}
    </div>`;
  }

  function LiftCard(p) {
    var c = p.campaign;
    var sel = R().useCallback(function (w) { return MC.metrics && MC.metrics.lift ? MC.metrics.lift(w, { campaignId: c.id }) : null; }, [c.id]);
    var lift = useSel(sel);
    if (!lift) {
      return h`<section className="cm-side-sec cm-liftcard" aria-labelledby="cmp-lift-title">
        ${p.bare ? null : h`<h2 className="cm-h3" id="cmp-lift-title">Lift vs held-out customers</h2>`}
        <p className="cm-muted cm-small">Lift appears once there is enough to compare with customers held out from all messages.</p>
      </section>`;
    }
    var tr = scalar(lift.treated), ct = scalar(lift.control);
    var metric = lift.metric || 'revenue per person';
    var money$ = /revenue|spend|value/.test(metric);
    function v(x) { return money$ ? (fin(x) ? '$' + x.toFixed(2) : DASH) : (fin(x) ? (Math.round(x * 100) / 100).toString() : DASH); }
    var body;
    if (!lift.ready || !fin(lift.liftPct)) {
      body = h`<p className="cm-lift"><strong>Too early</strong></p>
        <p className="cm-muted cm-small">${lift.note || 'Customers held out from all messages need more time before the comparison means anything.'}</p>`;
    } else {
      var up = lift.liftPct > 0;
      var spans = fin(lift.lo) && fin(lift.hi) && lift.lo < 0 && lift.hi > 0;
      if (spans) {
        body = h`<p className="cm-lift"><strong>Too close to call</strong></p>
          <p className="cm-lift-sentence">The held-out group is small${fin(lift.nControl) ? ' (' + num(lift.nControl) + (lift.nControl === 1 ? ' person)' : ' people)') : ''}, so the gap between ${fin(tr) ? v(tr) : 'reached customers'} and ${fin(ct) ? v(ct) : 'customers held out from all messages'} per person could still be noise.</p>
          <p className="cm-muted cm-small num">${fin(lift.nTreated) ? num(lift.nTreated) + ' people reached' : ''}${fin(lift.lo) ? ', likely ' + signedPct(lift.lo) + ' to ' + signedPct(lift.hi) + '.' : ''} ${lift.note || ''}</p>`;
      } else {
        body = h`<p className="cm-lift num"><strong>${signedPct(lift.liftPct)}</strong>
            ${fin(lift.lo) && fin(lift.hi) ? h`<span className="cm-muted"> (likely ${signedPct(lift.lo)} to ${signedPct(lift.hi)})</span>` : null}</p>
          <p className="cm-lift-sentence">${fin(tr) && fin(ct)
            ? 'People who got this campaign brought in ' + v(tr) + ' each, against ' + v(ct) + ' from customers held out from all messages: ' + (up ? 'a gain' : 'a drop') + ' of ' + pctUnits(Math.abs(lift.liftPct)) + '.'
            : 'Compared with customers held out from all messages, this campaign is ' + (up ? 'ahead' : 'behind') + ' by ' + pctUnits(Math.abs(lift.liftPct)) + ' on ' + metric + '.'}</p>
          <p className="cm-muted cm-small num">${fin(lift.nTreated) ? num(lift.nTreated) + ' people reached, ' : ''}${fin(lift.nControl) ? num(lift.nControl) + ' held out.' : ''} ${lift.note || ''}</p>`;
      }
    }
    return h`<section className="cm-side-sec cm-liftcard" aria-labelledby="cmp-lift-title">
      ${p.bare ? null : h`<h2 className="cm-h3" id="cmp-lift-title">Lift vs held-out customers</h2>`}${body}
      ${lift.label ? h`<p className="cm-muted cm-small" data-holdout=${lift.holdoutPct}>${lift.label}.</p>` : null}</section>`;
  }

  function PacingNote(p) {
    var c = p.campaign;
    var sel = R().useCallback(function (w) { return hasSel('campaignPacing') ? call('campaignPacing', w, c.id) : null; }, [c.id]);
    var pc = useSel(sel);
    if (!pc || !fin(pc.expectedByNow)) return null;
    function v(x) { return goalFmt(c.goal.type, x, true); }
    var early = pc.status === 'early';
    var ph = c.program ? programHealth(MC.store.getState(), c) : null;   /* an always-on program has no real target to be behind */
    if (ph) return null;   /* the Running figure above already says it in the same words */
    return h`<div className="cm-pacing" id="cmp-pacing">
      <p className="num">${early ? 'Too early to judge. ' : ''}Expected by now: <strong>${v(pc.expectedByNow)}</strong>${MID}you’re at <strong>${v(pc.actual)}</strong>${!early && fin(pc.delta) && pc.delta !== 0 ? MID + (pc.delta > 0 ? v(pc.delta) + ' ahead' : v(Math.abs(pc.delta)) + ' behind') : ''}</p>
      ${pc.recoverNote ? h`<${MC.ui.Details} summary="What it would take"><p className="cm-muted cm-small">${pc.recoverNote}</p><//>` : null}
    </div>`;
  }

  function MessageLoad(p) {
    var c = p.campaign, segCount = p.segCount;
    var sel = R().useCallback(function (w) { return MC.metrics && MC.metrics.load ? MC.metrics.load(w, { days: 7 }) : null; }, []);
    var ml = useSel(sel);
    var Panel = ui('Panel');
    if (!ml) {
      return h`<${Panel} id="cmp-load" title="Message load" sub="How many messages each person gets in a week."><p className="cm-muted cm-small">Message load isn’t available yet.</p><//>`;
    }
    var dist = Array.isArray(ml.distribution) ? ml.distribution : EMPTY;
    var cap = ml.cap, days = ml.days || 7;
    var total = dist.reduce(function (s, d) { return s + (d.profiles || 0); }, 0) || 1;
    var maxP = dist.reduce(function (m, d) { return Math.max(m, d.profiles || 0); }, 0) || 1;
    var mine = ml.byCampaign ? ml.byCampaign[c.id] : null;
    var perPerson = fin(mine) && segCount > 0 ? mine / segCount : null;
    var sub = fin(cap) ? 'Sends per person over the last ' + (days === 7 ? 'week' : days + ' days') + ', against your cap of ' + cap + '.' : 'Sends per person over the last week.';
    return h`<${Panel} id="cmp-load" title="Message load" sub=${sub}>
      ${perPerson != null ? h`<p className="num">This campaign sent about <strong>${perPerson.toFixed(1)}</strong> per person in its audience.</p>` : null}
      ${ml.text ? h`<p className=${cx('num', ml.status === 'over' && 'cm-warn-text')} data-load=${ml.status}>${ml.text}</p>` : null}
      ${dist.length ? h`<ul className="cm-load" aria-label="People by sends this week">${dist.map(function (d) {
        var over = fin(cap) && d.sends > cap;
        return h`<li key=${d.sends} className="cm-load-row">
          <span className="cm-load-k num">${d.sends} ${d.sends === 1 ? 'send' : 'sends'}</span>
          <span className="cm-load-track"><span className=${cx('cm-load-bar', over && 'is-over')} style=${{ width: Math.max(2, Math.round((d.profiles || 0) / maxP * 100)) + '%' }}></span></span>
          <span className="cm-load-v num">${num(d.profiles)}<span className="cm-muted"> (${Math.round((d.profiles || 0) / total * 100)}%)</span></span>
        </li>`;
      })}</ul>` : null}
      <p className="cm-muted cm-small">The bars cover everyone who can be messaged, not only this audience.</p>
    <//>`;
  }

  // Staged rollout (lane D): start with a share, release the rest if stage one holds up to the forecast.
  var ROLLOUT_CHOICES = [['off', 'Send to everyone at once'], ['10-24', 'Start with 10% for a day, then the rest if results hold'],
    ['25-24', 'Start with 25% for a day, then the rest if results hold'], ['10-48', 'Start with 10% for two days, then the rest if results hold']];
  function RolloutChooser(p) {
    var c = p.campaign, Sel = ui('Select'), Field = ui('Field');
    var es = R().useState(null), err = es[0], setErr = es[1];
    if (!(c.channels || EMPTY).some(isOwned) || !MC.launch) return null;
    var cur = c.rollout && c.rollout.state === 'stage' ? c.rollout.pct + '-' + c.rollout.hours : 'off';
    function change(v) {
      var r = v === 'off' ? dispatch('campaign/setRollout', { id: c.id, off: true }) : dispatch('campaign/setRollout', { id: c.id, pct: +v.split('-')[0], hours: +v.split('-')[1] });
      setErr(r.ok ? null : (r.error || 'That didn’t work.'));
    }
    if (cur === 'off' && !c.rollout) { /* nothing set */ }
    return h`<div className="cm-rollout-pick">
      <${Field} id="cmp-rollout" label="Rollout" hint="Email, SMS and push only. If the first stage is behind the forecast, the rest is held and you decide.">
        <${Sel} id="cmp-rollout" value=${cur} options=${ROLLOUT_CHOICES.map(function (o) { return { value: o[0], label: o[1] }; })} onChange=${change} />
      <//>
      <${Msg} text=${err} tone="crit" />
    </div>`;
  }
  // Where a staged rollout stands, and the decision when stage one fell short.
  function RolloutCard(p) {
    var c = p.campaign, ro = c.rollout, es = R().useState(null), err = es[0], setErr = es[1];
    if (!ro || !MC.launch) return null;
    var Panel = ui('Panel'), held = ro.state === 'held' && c.status === 'live', waiting = ro.state === 'stage' && c.status === 'live';
    function release() { var r = dispatch('campaign/setRollout', { id: c.id, state: 'released' }); setErr(r.ok ? null : (r.error || 'That didn’t work.')); }
    return h`<${Panel} id="cmp-rollout-card" title="Staged rollout" sub=${MC.launch.rolloutText(ro)}>
      ${held ? h`<div className="cm-rollout-decision" role="status">
        <p><strong>Stage one is behind the forecast.</strong> ${ro.result ? ro.result.text : ''} The other ${100 - ro.pct}% have not been sent.</p>
        <div className="cm-row"><${Btn} kind="primary" id="cmp-rollout-release" onClick=${release}>Send the rest now<//>
          <span className="cm-muted cm-small">Or leave it held while you change the copy, offer or audience.</span></div>
      </div>` : null}
      ${waiting ? h`<div className="cm-row"><${Btn} kind="secondary" size="sm" id="cmp-rollout-release" onClick=${release}>Send the rest now<//></div>` : null}
      <${Msg} text=${err} tone="crit" />
    <//>`;
  }

  function SchedulePanel(p) {
    var React = R();
    var c = p.campaign;
    var es = React.useState(null), err = es[0], setErr = es[1];
    var items = useSel(R().useCallback(function (w) {
      if (!MC.guardrails || !has(MC.guardrails, 'preflight')) return null;
      return { v: w.campaigns, vv: w.variants, s: w.segments };
    }, []), MC.util && MC.util.shallowEqual);
    var checks = React.useMemo(function () {
      var w = getWorld();
      if (!w || !MC.guardrails || !has(MC.guardrails, 'preflight')) return null;
      try { return MC.guardrails.preflight(w, c) || EMPTY; } catch (e) { return null; }
    }, [c, items]);
    var GL = MC.ui && MC.ui.GuardrailList;
    var fails = checks ? checks.filter(function (x) { return x.status === 'fail'; }).length : 0;
    var rs = readyState(c);
    var who = usePersona();
    var canSchedule = canDo(who, 'schedule');
    var info = useChecks(c);
    var pending = info ? info.pending.filter(function (x) { return x.to === 'done'; }) : EMPTY;
    var wouldPass = rs.all || (pending.length > 0 && rs.items.every(function (k) { return (rs.r[k] && rs.r[k].done) || pending.some(function (x) { return x.item === k; }); }));
    function schedule() {
      if (!rs.all && pending.length) { var rc = dispatch('launch/runChecks', { id: c.id }); if (!rc.ok) { setErr(rc.error || 'The checks could not run.'); return; } }   /* P9-D: the checks run on the request to schedule */
      var r = dispatch('campaign/setStatus', { id: c.id, status: 'scheduled' });
      if (r.ok) { setErr(null); p.onClose(); } else setErr(r.error || 'Couldn’t schedule this campaign.');
    }
    var Panel = ui('Panel');
    /* lane Q: opening Schedule is the moment you are about to publish. The Campaign Manager walks the launch checklist, fixes what policy lets it fix
       (each fix logged and undoable) and asks about the rest, in the pane below. Free: you asked to go live. */
    R().useEffect(function () { if (MC.moments) MC.moments.fire('publish', MC.moments.launchInfo(c), { campaignId: c.id }); }, [c.id]);
    var LaunchPane = MC.ui && MC.ui.companion && MC.ui.companion.Pane, lInfo = MC.moments ? MC.moments.launchInfo(c) : null, lHost = R().useMemo(function () { return lInfo ? { send: function (t, extra) { return MC.threads.send(lInfo, t, extra); }, keep: function () {}, drop: function () {}, stale: function () { return false; } } : null; }, [c.id]);
    useSel(function (w) { return w ? w.threads : null; });   // the thread appears once the moment has spoken
    var lThread = lInfo && MC.threads ? MC.threads.byKey(getWorld(), MC.threads.key(lInfo)) : null;
    return h`<${Panel} id="cmp-schedule" title="Schedule this campaign" sub=${'Starts ' + dayLabel(dayOf(c.startTick)) + '. Preflight checks must pass first.'}>
      ${LaunchPane && lThread && lHost ? h`<div className="cm-preflight" id="cmp-preflight"><${LaunchPane} surface="launch" info=${lInfo} host=${lHost} className="cp--launch" /></div>` : null}
      <${Collisions} campaignId=${c.id} id="cmp-schedule-collisions" />
      <${Forecast} campaign=${c} id="cmp-schedule-forecast" />
      <${RolloutChooser} campaign=${c} />
      ${checks && GL ? h`<${GL} items=${checks.map(function (x) { return { id: x.id, label: x.label, status: x.status, detail: x.detail, blocking: x.status === 'fail' }; })} ariaLabel="Preflight checks" />`
        : h`<p className="cm-muted">Preflight checks are unavailable right now.</p>`}
      <p className="cm-small num" id="cmp-schedule-ready">${rs.all ? 'Launch checklist done (' + rs.total + ' of ' + rs.total + ').'
        : (wouldPass ? 'Launch checklist: ' + rs.done + ' of ' + rs.total + ' done. The rest run when you schedule.' : 'Launch checklist: ' + rs.done + ' of ' + rs.total + ' done.')} ${rs.all ? null : h`<${Link} onClick=${function () { setFocus({ tab: 'readiness' }); p.onClose(); }}>Open readiness<//>`}</p>
      <${Msg} text=${err} tone="crit" />
      <div className="cm-row cm-gap-top">
        <${Btn} kind="primary" id="cmp-schedule-confirm" disabled=${!checks || fails > 0 || !wouldPass || !canSchedule} onClick=${schedule}>Schedule campaign<//>
        <${Btn} kind="ghost" onClick=${p.onClose}>Not yet<//>
        ${fails ? h`<span className="cm-muted cm-small">${plural(fails, 'check needs', 'checks need')} fixing first.</span>` : null}
        ${!canSchedule ? h`<span className="cm-muted cm-small">Your role can’t schedule campaigns.</span>` : null}
      </div>
    <//>`;
  }

  function EditDetails(p) {
    var React = R();
    var c = p.campaign;
    var H = MC.hooks || {};
    var source = React.useMemo(function () {
      return { name: c.name, target: c.goal.target, endDay: dayOf(c.endTick), brief: typeof c.brief === 'string' ? c.brief : ((c.brief && c.brief.notes) || '') };
    }, [c.name, c.goal.target, c.endTick, c.brief]);
    var draft = H.useDraft ? H.useDraft(source) : { value: source, set: function () {}, dirty: false };
    var es = React.useState(null), err = es[0], setErr = es[1];
    var v = draft.value;
    var TI = ui('TextInput'), NI = ui('NumberInput'), TA = ui('TextArea'), Field = ui('Field');
    var completed = c.status === 'completed';
    function set(k, val) { draft.set(function (d) { var n = Object.assign({}, d); n[k] = val; return n; }); }
    function save() {
      var patch = {};
      if (v.name !== c.name) patch.name = v.name;
      if (!completed && Number(v.target) !== c.goal.target) patch.goal = { type: c.goal.type, target: Number(v.target) };
      if (!completed && v.endDay !== dayOf(c.endTick)) patch.endTick = tickOf(v.endDay, 0);
      var briefNow = typeof c.brief === 'string' ? c.brief : ((c.brief && c.brief.notes) || '');
      if (v.brief !== briefNow) patch.brief = typeof c.brief === 'object' && c.brief ? Object.assign({}, c.brief, { notes: v.brief }) : v.brief;
      if (!Object.keys(patch).length) { p.onClose(); return; }
      var r = dispatch('campaign/update', { id: c.id, patch: patch });
      if (r.ok) { setErr(null); if (draft.commit) draft.commit(); p.onClose(); } else setErr(r.error || 'Couldn’t save.');
    }
    var Chip = MC.ui && MC.ui.ConflictChip;
    var Panel = ui('Panel');
    return h`<${Panel} id="cmp-edit" title="Edit brief" sub=${completed ? 'Completed campaigns keep their goal and dates.' : 'Changes apply from the next send.'}>
      ${draft.conflict && Chip ? h`<${Chip} agentId=${agentIdOf(c.updatedBy) || 'user'} onTheirs=${draft.takeTheirs} onMine=${draft.keepMine} />` : null}
      <div className="cm-form-grid">
        <${Field} id="cmp-edit-name" label="Campaign name"><${TI} id="cmp-edit-name" value=${v.name} maxLength=${80} onChange=${function (x) { set('name', x); }} /><//>
        ${!completed ? h`<${Field} id="cmp-edit-target" label=${'Goal: ' + (GOAL_LABEL[c.goal.type] || c.goal.type)}>
            <${NI} id="cmp-edit-target" value=${v.target} min=${1} step=${c.goal.type === 'revenue' ? 500 : 5} onChange=${function (x) { set('target', x); }} /><//>` : null}
        ${!completed ? h`<${Field} id="cmp-edit-end" label="End date" hint="The campaign stops at the start of this day.">
            <${TI} id="cmp-edit-end" type="date" value=${ymd(v.endDay)} onChange=${function (x) { var d = dayOfYmd(x); if (d !== null) set('endDay', d); }} /><//>` : null}
      </div>
      <${Field} id="cmp-edit-brief" label="Brief"><${TA} id="cmp-edit-brief" value=${v.brief} rows=${3} maxLength=${400} onChange=${function (x) { set('brief', x); }} /><//>
      <${Msg} text=${err} tone="crit" />
      <div className="cm-row cm-gap-top">
        <${Btn} kind="primary" id="cmp-edit-save" disabled=${!draft.dirty} onClick=${save}>Save changes<//>
        <${Btn} kind="ghost" onClick=${p.onClose}>Cancel<//>
      </div>
    <//>`;
  }

  function detailSentence(c) {
    var st = { live: 'Live', paused: 'Paused', scheduled: 'Starts ' + dayLabel(dayOf(c.startTick)), draft: 'Draft, not sent yet', completed: 'Finished' }[c.status] || c.status;
    return st + ': ' + GOAL_LABEL[c.goal.type] + ' goal ' + goalFmt(c.goal.type, c.goal.target, true) + '.';
  }
  // The goal and its one canonical status (MC.metrics.mission band for a goal the campaign serves; the campaign's own goal otherwise).
  function GoalStatus(p) {
    var c = p.campaign, X = MC.xref, Xl = MC.ui && MC.ui.Xlink;
    var info = useSel(R().useCallback(function (w) {
      var ms = X && X.missionsOf ? X.missionsOf(w, 'campaign', c.id) : EMPTY, m = ms[0] || null;
      var mm = m && MC.metrics && MC.metrics.mission ? MC.metrics.mission(w, m.id) : null;
      var st = call('campaignStats', w, c.id), g = st && st.goal;
      var title = m ? (X.missionTitle ? X.missionTitle(m) : m.title) : null;
      function f(v, t) { return goalFmt(t || c.goal.type, v, true); }
      var mt = mm && mm.metric === 'revenue' ? 'revenue' : 'count';
      var status = '', tone = '';
      if (mm && mm.band === 'missed') { status = 'Missed, ' + f(Math.abs(mm.target - mm.value), mt) + (mm.direction === 'atMost' ? ' over the limit' : ' short'); tone = 'warn'; }
      else if (mm && mm.band === 'met') { status = 'Met, ' + f(mm.value, mt) + ' of ' + f(mm.target, mt); tone = 'good'; }
      else if (mm && mm.text) status = mm.text.replace(/\.$/, '');
      else if (!m && g && c.status === 'completed' && fin(g.value)) {
        var met = g.value >= c.goal.target;
        status = met ? 'Met, ' + f(g.value) + ' of ' + f(c.goal.target) : 'Missed, ' + f(c.goal.target - g.value) + ' short'; tone = met ? 'good' : 'warn';
      }
      return { id: m ? m.id : null, title: title, status: status, tone: tone };
    }, [c.id, c.status, c.goal.type, c.goal.target]), MC.util && MC.util.shallowEqual) || {};
    var label = info.title || (GOAL_LABEL[c.goal.type] || c.goal.type) + ' ' + goalFmt(c.goal.type, c.goal.target, true);
    // Goal-made campaigns name their goal in the shared Xref line above; here only the goal's canonical status.
    if (info.id) return info.status ? h`<span className="cm-goalline" id="cmp-goal-status" data-tone=${info.tone || ''}>Goal status: ${info.status}</span>` : null;
    return h`<span className="cm-goalline" id="cmp-goal-status" data-tone=${info.tone || ''}>Goal: ${label}${info.status ? h`<span className="cm-goalline-st">${MID}${info.status}</span>` : null}</span>`;
  }
  /* The journey drawn as a route: the main path of the steps (entry, sends by channel, waits, forks, exit). Decorative; the list underneath is the real one. */
  function routePath(c) {
    var st = (c.journey && c.journey.steps) || EMPTY, by = {}, out = [], seen = {}, cur = st[0];
    st.forEach(function (x) { by[x.id] = x; });
    while (cur && !seen[cur.id] && out.length < 14) {
      seen[cur.id] = 1; out.push(cur);
      cur = by[cur.type === 'decide' ? cur.yes : cur.next];
    }
    return out;
  }
  function JourneyStrip(p) {
    var path = routePath(p.campaign), IconC = MC.ui && MC.ui.Icon;
    if (path.length < 2) return null;
    return h`<ol className="cm-route" aria-label="The journey, main path">${path.map(function (x) {
      var kind = x.type === 'send' ? 'send' : x.type === 'decide' ? 'fork' : x.type === 'wait' ? 'wait' : x.type === 'exit' ? 'end' : 'start';
      return h`<li key=${x.id} className=${'cm-rn is-' + kind}>
        <span className="cm-rn-node" aria-hidden="true">${kind === 'send' && IconC ? h`<${IconC} name=${(MC.icons && MC.icons[x.channel]) ? x.channel : 'email'} size=${14} />` : null}</span>
        <span className="cm-rn-t">${x.type === 'send' ? chLabel(x.channel) : x.type === 'wait' ? x.label.replace(/^Wait\s*/i, '') : x.type === 'decide' ? x.label : x.type === 'exit' ? 'End' : 'Start'}</span></li>`;
    })}</ol>`;
  }
  function DetailHeader(p) {
    var React = R();
    var c = p.campaign, tick = p.tick;
    var cs = React.useState(false), confirmEnd = cs[0], setConfirmEnd = cs[1];
    var es = React.useState(null), err = es[0], setErr = es[1];
    var IC = MC.ui && MC.ui.InlineConfirm;
    // one way to change a campaign's state on every page: the same sentence and Undo (MC.commands.campaignControl)
    function status(st) {
      var op = { paused: 'pause', live: 'resume', draft: 'unschedule', completed: 'end' }[st], r = op && MC.commands && MC.commands.campaignControl ? MC.commands.campaignControl(op, c.id) : dispatch('campaign/setStatus', { id: c.id, status: st });
      setErr(r.ok ? null : (r.error || r.message || 'That didn’t work.'));
    }
    var BKh = MC.bulk, wh = getWorld(), archivedHere = !!(BKh && wh && BKh.isArchived(wh, 'campaign', c.id));
    function archiveOp(op) { var r = MC.commands.campaignControl(op, c.id); setErr(r.ok ? null : (r.error || r.message || 'That didn’t work.')); }
    var aId = agentIdOf(c.updatedBy);
    var actions = [];
    if (c.status === 'draft') {
      actions.push(h`<${Btn} key="plan" kind="primary" id="cmp-continue" onClick=${function () { continuePlanning(c); }}>Continue planning<//>`);
      actions.push(h`<${Btn} key="sch" kind="secondary" id="cmp-schedule-open" onClick=${p.onSchedule}>Schedule${ELL}<//>`);
    } else if (c.status === 'scheduled') {
      actions.push(h`<${Btn} key="edit" kind="secondary" id="cmp-edit-open" onClick=${p.onEdit}>Edit brief<//>`);
      actions.push(h`<${Btn} key="un" kind="ghost" id="cmp-unschedule" onClick=${function () { status('draft'); }}>Move back to draft<//>`);
    } else if (c.status === 'live' || c.status === 'paused') {
      actions.push(h`<${Btn} key="edit" kind="ghost" id="cmp-edit-open" onClick=${p.onEdit}>Edit brief<//>`);
      actions.push(c.status === 'live'
        ? h`<${Btn} key="pause" kind="secondary" id="cmp-pause" onClick=${function () { status('paused'); }}>Pause campaign<//>`
        : h`<${Btn} key="resume" kind="primary" id="cmp-resume" onClick=${function () { status('live'); }}>Resume<//>`);
      if (!confirmEnd) actions.push(h`<${Btn} key="end" kind="ghost" id="cmp-end" onClick=${function () { setConfirmEnd(true); }}>End campaign${ELL}<//>`);
    } else {
      actions.push(h`<${Btn} key="dup" kind="secondary" id="cmp-duplicate" onClick=${function () { duplicateBrief(c); }}>Duplicate brief<//>`);
    }
    // Duplicate means one thing on every page (open the planner with this brief); archive and restore are offered here as on the board and in the palette
    if (c.status !== 'completed') actions.push(h`<${Btn} key="dup2" kind="ghost" id="cmp-duplicate" onClick=${function () { duplicateBrief(c); }}>Duplicate brief<//>`);
    if (archivedHere) actions.push(h`<${Btn} key="rest" kind="ghost" id="cmp-restore" onClick=${function () { archiveOp('restore'); }}>Restore<//>`);
    else if (c.status !== 'live' && c.status !== 'scheduled' && MC.commands && MC.commands.campaignControl) actions.push(h`<${Btn} key="arch" kind="ghost" id="cmp-archive" onClick=${function () { archiveOp('archive'); }}>Archive<//>`);
    /* one agent channel: the journey tab has its own page agent (Walk me through a customer); every other tab asks here */
    if (p.tab !== 'journey' && MC.ui && MC.ui.PageAgent && MC.pageAgents) actions.push(h`<${MC.ui.PageAgent} key="ask" id="campaign" route="campaigns" part="campaign" object=${{ kind: 'campaign', id: c.id }} label=${'the campaign “' + c.name + '”'} roleId="planner" entry="Ask about this campaign" intro=${function (w2) { return MC.pageAgents.intro.campaign(w2, c.id); }} />`);
    var Thumb = ui('CampaignThumb'), CI = ui('ChannelIcons'), SD = ui('StatusDot'), Det = ui('Details');
    var tone = c.status === 'completed' ? 'done' : c.status === 'draft' ? 'idle' : c.status === 'paused' ? 'ask' : 'live';
    return h`<header className="cm-detail-head">
      <${Link} className="cm-back" id="cmp-back" onClick=${function () { setFocus({ mode: p.backMode || 'board', id: null }); }}>${LARR} Campaigns<//>
      <div className="cm-detail-titlerow">
        ${Thumb ? h`<${Thumb} id=${c.id} size="lg" className="cm-detail-thumb" />` : null}
        <div className="cm-detail-titles">
          <h1 id="page-title" tabIndex="-1" className="cm-h1">${c.name}</h1>
          <p className="cm-detail-meta">
            ${SD ? h`<${SD} tone=${tone} />` : null}<${Status} status=${c.status} />
            <span className="num">${dateRange(c.startTick, c.endTick, c.id)}</span>
            ${CI ? h`<${CI} channels=${c.channels} />` : null}
          </p>
          <p className="cm-sub" id="cmp-detail-sentence">${detailSentence(c)}</p>
        </div>
        <div className="cm-row cm-detail-actions">${actions}</div>
      </div>
      <${JourneyStrip} campaign=${c} />
      <${MadeBy} kind="campaign" id=${c.id} />
      ${Det ? h`<${Det} summary="Goal status and recent changes" open=${false}><p className="cm-detail-meta"><${GoalStatus} campaign=${c} />
          ${aId ? h`<${AgentNote} text=${'Changed by ' + agentName(aId) + ', ' + rel(c.updatedTick, tick)} />` : null}</p><//>` : null}
      ${confirmEnd && IC ? h`<${IC} id="cmp-end-confirm" tone="crit" message=${'End “' + c.name + '” now? Sends and ad spend stop today. This can’t be reopened.'}
          confirmLabel="End campaign" cancelLabel="Keep running"
          onConfirm=${function () { setConfirmEnd(false); status('completed'); }} onCancel=${function () { setConfirmEnd(false); }} />` : null}
      <${Msg} text=${err} tone="crit" />
    </header>`;
  }

  /* ---------------- Overview ---------------- */
  function Figure(p) {
    var FigC = p.fig && MC.ui && MC.ui.Fig;   /* Round 6: a figure can answer "how was this counted?" */
    return h`<div className="cm-fig">
      <span className="cm-fig-label">${p.label}</span>
      <span className="cm-fig-value num">${FigC ? h`<${FigC} agent="campaign" spec=${p.fig}>${p.value}<//>` : p.value}</span>
      ${p.sub ? h`<span className="cm-fig-sub num">${p.sub}</span>` : null}
      ${p.children || null}
    </div>`;
  }

  function Leaderboard(p) {
    var React = R();
    var c = p.campaign;
    var chs = c.channels;
    var ss = React.useState(chs[0]), ch = chs.indexOf(ss[0]) >= 0 ? ss[0] : chs[0], setCh = ss[1];
    var sel = React.useCallback(function (w) { return call('variantStats', w, c.id, ch); }, [c.id, ch]);
    var rows = useSel(sel) || EMPTY;
    var Seg = MC.ui && MC.ui.Segmented;
    var AB = MC.ui && MC.ui.AllocationBar;
    var hasPrev = rows.some(function (r) { return r.prevShare != null; });
    var reward = rows[0] && rows[0].reward === 'clicks' ? 'Click/send' : 'Conv/send';
    return h`<div className="cm-board-lb">
      ${Seg && chs.length > 1 ? h`<${Seg} id="cmp-lb-ch" label="Channel" size="sm" value=${ch} onChange=${setCh}
          options=${chs.map(function (x) { return { value: x, label: chLabel(x) }; })} />` : null}
      ${AB && rows.length ? h`<div className="cm-lb-alloc">
          <p className="cm-label">Traffic split${hasPrev ? ' (thin bar shows the split before the last change)' : ''}</p>
          <${AB} parts=${rows.filter(function (r) { return r.status === 'live' || r.share > 0; }).map(function (r) { return { key: r.id, label: 'Variant ' + r.name, share: r.share }; })}
            previous=${hasPrev ? rows.reduce(function (m, r) { m[r.id] = r.prevShare || 0; return m; }, {}) : null} />
        </div>` : null}
      ${rows.length ? h`<div className="k-scroll-x"><table className="cm-table cm-table-stack">
        <thead><tr><th scope="col">Variant</th><th scope="col">Author</th><th scope="col" className="is-num">Sends</th>
          <th scope="col" className="is-num">Open</th><th scope="col" className="is-num">Click</th>
          <th scope="col" className="is-num">${reward}</th><th scope="col" className="is-num" title="Probability this variant is truly the best one">Chance best</th></tr></thead>
        <tbody>${rows.map(function (r) {
          var aId = agentIdOf(r.author);
          var rate = r.reward === 'clicks' ? r.clickRate : r.convPerSend;
          return h`<tr key=${r.id}>
            <td data-label="Variant"><span className="cm-strong">${r.name}</span> ${r.status !== 'live' ? h`<span className="cm-muted cm-small">${r.status}</span>` : null}</td>
            <td data-label="Author">${aId ? h`<${AgentNote} text=${agentName(aId)} />` : h`<span className="cm-muted">You</span>`}</td>
            <td data-label="Sends" className="is-num num">${num(r.sends)}</td>
            <td data-label="Open" className="is-num num">${isOwned(ch) ? pct(r.openRate) : DASH}</td>
            <td data-label="Click" className="is-num num">${pct(r.clickRate)}</td>
            <td data-label=${reward} className="is-num num" title=${r.ci ? '95% interval ' + pct(r.ci[0], 2) + ' to ' + pct(r.ci[1], 2) : ''}>${pct(rate, 2)}${r.ci && r.sends > 0 ? h`<span className="cm-muted cm-small"> ±${pct((r.ci[1] - r.ci[0]) / 2, 2)}</span>` : null}</td>
            <td data-label="Chance best" className="is-num num">${fin(r.pBest) ? pct(r.pBest, 0) : DASH}</td>
          </tr>`;
        })}</tbody>
      </table></div>` : h`<p className="cm-muted">No variants on ${chLabel(ch)} yet.</p>`}
    </div>`;
  }

  function Overview(p) {
    var React = R();
    var c = p.campaign, tick = p.tick;
    var stats = useStats(c.id);
    var t = dayOf(tick);
    var fromDay = Math.max(dayOf(c.startTick), t - 29);
    var toDay = Math.min(t, lastDayOf(c.endTick));
    var metric = GOAL_METRIC[c.goal.type] || 'revenue';
    var seriesSel = React.useCallback(function (w) {
      if (toDay < fromDay) return EMPTY;
      return call('series', w, { metric: metric, campaignIds: [c.id], fromDay: fromDay, toDay: toDay }) || EMPTY;
    }, [c.id, metric, fromDay, toDay]);
    var series = useSel(seriesSel) || EMPTY;
    var markSel = React.useCallback(function (w) { return call('agentMarkers', w, { campaignIds: [c.id], fromDay: fromDay, toDay: toDay }) || EMPTY; }, [c.id, fromDay, toDay]);
    var marks = useSel(markSel) || EMPTY;
    var propSel = React.useCallback(function (w) { return call('proposalsFor', w, c.id) || EMPTY; }, [c.id]);
    var props = useSel(propSel) || EMPTY;
    var askSel = React.useCallback(function (w) { return MC.metrics && MC.metrics.asks ? MC.metrics.asks(w) : null; }, []);
    var askSnap = useSel(askSel), goalAsks = [];   // the goal's own open question about this campaign is the one item (Inbox, Home and here agree)
    if (askSnap && askSnap.missionAsks) goalAsks = askSnap.missionAsks.filter(function (x) { var mm = MC.store.getState().missions.byId[x.missionId]; return mm && mm.data && mm.data.campaignId === c.id; });
    var pending = props.filter(function (x) { return x.status === 'pending'; });
    var applied = props.filter(function (x) { return x.status === 'applied' || x.status === 'auto' || x.status === 'undone'; });
    var LC = chart('LineChart');
    var PC = MC.ui && MC.ui.ProposalCard;
    var Panel = ui('Panel');
    var g = (stats && stats.goal) || null;
    var started = c.status !== 'draft' && c.status !== 'scheduled';
    var markers = React.useMemo(function () {
      var byDay = {}, out = [];
      marks.forEach(function (m) { (byDay[m.day] = byDay[m.day] || []).push(m); });
      Object.keys(byDay).forEach(function (d) {
        var l = byDay[d];
        out.push({ id: 'cmp-mark-' + d, x: Number(d), kind: 'agent', label: l.length === 1 ? l[0].label : l.length + ' agent changes on ' + dayShort(Number(d)) });
      });
      return out;
    }, [marks]);
    var points = series.map(function (s) { return { x: s.day, y: s.value }; });
    var ph = c.status === 'live' ? programHealth(MC.store.getState(), c) : null;
    var out = ph || outlookOf(g, c.status);
    var paceText = ph ? null : stats && fin(stats.pace) ? (stats.pace > 1.1 ? 'Ahead of plan' : stats.pace < 0.9 ? 'Behind plan' : 'On plan') : null;

    var figures = started && stats ? h`<div className="cm-figs" role="group" aria-label="Campaign results to date">
        ${ph ? h`<${Figure} label="Running" value=${ph.n} sub=${ph.noun + ' this month' + (ph.cmp ? ', ' + ph.cmp : '')} />` : h`<${Figure} label=${GOAL_LABEL[c.goal.type] + ' vs goal'} value=${goalFmt(c.goal.type, g ? g.value : null, true)}
          sub=${'of ' + goalFmt(c.goal.type, c.goal.target, true) + (g && fin(g.projected) && c.status !== 'completed' ? MID + 'projected ' + goalFmt(c.goal.type, g.projected, true) : '')}>
          <${Meter} value=${g ? g.value : 0} max=${Math.max(c.goal.target, (g && g.projected) || 0, (g && g.value) || 0) * 1.05}
            goal=${c.goal.target} ghost=${g && fin(g.projected) ? g.projected : null} tone=${out.tone === 'crit' ? 'crit' : out.tone === 'warn' ? 'warn' : 'accent'}
            label=${GOAL_LABEL[c.goal.type] + ' progress toward goal'} />
        <//>`}
        <${Figure} label="Orders from clicks" fig=${{ k: 'conv', id: c.id }} value=${num(stats.conv)} sub=${(c.goal.type === 'reactivation' && g ? num(g.value) + ' of them won back' + MID : '') + num(stats.sends) + ' sends'} />
        <${Figure} label="Return on spend" fig=${{ k: 'rev', part: 'campaign', id: c.id }} value=${fin(stats.roas) ? ratio(stats.roas) : DASH} sub=${money(stats.cost, true) + ' spent'} />
        ${c.status === 'completed'
          ? h`<${Figure} label="Spent" value=${money(stats.cost, true)} sub=${'of ' + money(c.budget.total, true) + ' budget' + (c.budget.total > 0 ? ' (' + pct(stats.cost / c.budget.total, 0) + ')' : '')} />`
          : h`<${Figure} label="Spend pace" value=${fin(stats.pace) ? pct(stats.pace, 0) : DASH} sub=${paceText ? paceText + MID + money(c.budget.total, true) + ' budget' : money(c.budget.total, true) + ' budget'} />`}
      </div>` : null;

    var segs = useSel(React.useCallback(function (w) { return w.segments; }, []));
    var shs = React.useState(false), showAll = shs[0], setShowAll = shs[1];
    var seg = segs && segs.byId ? segs.byId[c.segmentId] : null;
    var briefText = typeof c.brief === 'string' ? c.brief : (c.brief && c.brief.notes) || '';
    var planPanel = h`<${Panel} id="cmp-plan-summary" title="Plan" sub=${c.status === 'draft' ? 'Draft. Agents never change drafts; schedule it when preflight checks pass.' : 'Scheduled. It goes live on ' + dayLabel(dayOf(c.startTick)) + '.'}>
        ${briefText ? h`<p className="cm-brief-text">${briefText}</p>` : null}
        <dl className="cm-facts cm-facts-plain">
          <div className="cm-fact"><dt>Goal</dt><dd className="num">${goalFmt(c.goal.type, c.goal.target, true)}${c.goal.type === 'revenue' ? '' : ' ' + (GOAL_NOUN[c.goal.type] || '')}</dd></div>
          <div className="cm-fact"><dt>Budget</dt><dd className="num">${money(c.budget.total, true)}</dd></div>
          <div className="cm-fact"><dt>Audience</dt><dd className="cm-fact-text">${seg ? seg.name : 'Not set'}</dd></div>
          <div className="cm-fact"><dt>Runs</dt><dd className="cm-fact-text num">${plural(Math.max(1, dayOf(c.endTick) - dayOf(c.startTick)), 'day', 'days')}</dd></div>
        </dl>
        <p className="cm-muted cm-small cm-gap-top">${chList(c.channels)}${MID}${toneLabel(c.tone)} tone${MID}${offerLabel(c.offer)}</p>
        ${c.status === 'draft' || c.status === 'scheduled' ? h`<div className="cm-gap-top"><${Forecast} campaign=${c} /></div>` : null}
        ${/* Phase 4b lane G (D5): sliders that redraw the forecast range */ (c.status === 'draft' || c.status === 'scheduled') && MC.ui && MC.ui.WhatIf ? h`<div className="cm-gap-top"><${MC.ui.WhatIf} mode="campaign" campaign=${c} /></div>` : null}
      <//>`;
    if (!started) {
      return h`<div className="cm-overview">
        <div className="cm-ov-main">${planPanel}<${RolloutCard} campaign=${c} /></div>
        <aside className="cm-ov-side" aria-label="Agents on this campaign">
          <section className="cm-side-sec"><h2 className="cm-h3">Agents</h2>
            <p className="cm-muted cm-small">${c.status === 'draft' ? 'Agents never change drafts. Once the campaign is live they tune send times, traffic splits and budget within your guardrails.' : 'Agents start tuning send times, traffic splits and budget once the campaign is live.'}</p>
          </section>
        </aside>
      </div>`;
    }
    return h`<div className="cm-overview">
      <div className="cm-ov-main">
        <${RolloutCard} campaign=${c} />
        <${Panel} id="cmp-results" title="Results" sub=${started ? (out.label + (stats && stats.daysLeft > 0 ? MID + plural(stats.daysLeft, 'day', 'days') + ' left' : '')) : 'Results appear once the campaign goes live on ' + dayLabel(dayOf(c.startTick)) + '.'}>
          ${figures}
          ${c.status !== 'completed' ? h`<${PacingNote} campaign=${c} />` : null}
          ${started && LC ? h`<div className="cm-chart">
              <${LC} series=${[{ id: 'm', label: GOAL_LABEL[c.goal.type] + ' per day', points: points }]} markers=${markers}
                yFormat=${c.goal.type === 'revenue' ? 'moneyCompact' : 'int'} xFormat=${dayShort} height=${220}
                ariaLabel=${GOAL_LABEL[c.goal.type] + ' per day for ' + c.name} emptyText="Daily results appear after the first full day." />
            </div>` : null}
        <//>
        <${MC.ui.Details} id="cmp-variants-details" summary="Message variants: which version wins (a variant is one version of a message being tested)">
          <${Panel} id="cmp-variants" title="Variant leaderboard" sub="Variant Optimizer shifts traffic toward the leader within your guardrails.">
            <${Leaderboard} campaign=${c} />
          <//>
        <//>
      </div>
      <aside className="cm-ov-side" aria-label="Agent activity on this campaign">
        ${pending.length + goalAsks.length ? h`<section className="cm-side-sec" aria-labelledby="cmp-pending-title">
            <h2 className="cm-h3" id="cmp-pending-title">Waiting for you <span className="cm-count num">${pending.length + goalAsks.length}</span></h2>
            <ul className="cm-prop-list">${goalAsks.map(function (x) {
              return h`<li key=${'ask-' + x.missionId + x.ask.id} className="cm-prop-flat" data-goal-ask=${x.ask.id}>
                <p className="cm-tl-title">${x.ask.question}</p>
                <div className="cm-ask-opts" role="group" aria-label="Your answer">${(x.ask.options || EMPTY).map(function (o) {
                  return h`<${Btn} key=${o} kind=${o === x.ask.default ? 'primary' : 'secondary'} size="sm" onClick=${function () { try { MC.missions.answerAndTell(x.missionId, x.ask.id, o); } catch (e) { if (window.console) console.error(e); } }}>${o}<//>`;
                })}</div>
              </li>`;
            })}${pending.map(function (pr) {
              return h`<li key=${pr.id} className="cm-prop-flat">${PC ? h`<${PC} id=${pr.id} compact=${true} flat=${true} />` : h`<p>${pr.title}</p>`}</li>`;
            })}</ul>
          </section>` : null}
        <section className="cm-side-sec" aria-labelledby="cmp-changes-title">
          <h2 className="cm-h3" id="cmp-changes-title">Agent changes</h2>
          ${applied.length ? h`<ol className="cm-timeline">${(showAll ? applied : applied.slice(0, 3)).map(function (pr) {
            return h`<li key=${pr.id}>
              <${AgentNote} text=${agentName(pr.agentId) + MID + rel(pr.appliedTick, tick)} />
              <p className=${cx('cm-tl-title', pr.status === 'undone' && 'is-undone')}>${pr.title}</p>
              ${pr.status === 'undone' ? h`<span className="cm-muted cm-small">Undone</span>` : null}
            </li>`;
          })}</ol>${applied.length > 3 ? h`<${Link} id="cmp-changes-toggle" onClick=${function () { setShowAll(!showAll); }}>${showAll ? 'Show fewer' : 'Show all ' + applied.length}<//>` : null}` : h`<p className="cm-muted cm-small">${c.status === 'draft' ? 'Agents never change drafts. They start once the campaign is live.' : 'No agent changes yet.'}</p>`}
        </section>
        <${MC.ui.Details} id="cmp-lift-details" summary="Lift: how much better than not messaging (compared with held-out customers)">
          <${LiftCard} campaign=${c} />
        <//>
      </aside>
    </div>`;
  }

  /* ---------------- Journey ---------------- */
  function plainTok(t) { return String(t || '').replace(/\{(\w+)(?:\|([^}]*))?\}/g, function (x, n, fb) { return fb || n.replace(/_/g, ' '); }); }
  // What a send step delivers: the message(s) this campaign runs on that channel, their blocks, and the words of the channel version.
  function stepSends(w, c, ch) {
    var K = MC.content, X = MC.xref, out = [];
    if (!K || !X || !ch) return out;
    X.messagesOfCampaign(w, c.id).forEach(function (x) {
      if (x.channels.indexOf(ch) < 0) return;
      var msg = K.message(w, x.id), r = K.render(w, x.id, ch, {}), f = (r && r.fields) || {};
      var t = ch === 'email' ? (f.headline || f.subject) : ch === 'sms' ? f.sms : ch === 'push' ? ((f.pushTitle || '') + ' ' + (f.pushBody || '')) : (f.socialHeadline || f.socialText);
      var blocks = msg ? K.blockIdsOf(msg).map(function (b) { return K.block(w, b); }).filter(function (b) { return b && b.kind !== 'image' && b.kind !== 'product'; }) : EMPTY;
      out.push({ id: x.id, name: x.name, version: plainTok(t), blocks: blocks.slice(0, 4).map(function (b) { return { id: b.id, kind: (K.KIND_LABEL && K.KIND_LABEL[b.kind]) || b.kind, text: plainTok(K.textOf(b)) }; }) });
    });
    return out;
  }
  function StepSends(p) {
    var w = getWorld(), c = p.campaign, step = p.step;
    var sends = w && step && step.type === 'send' ? stepSends(w, c, step.channel) : EMPTY;
    if (!sends.length) return null;
    return h`<div className="cm-sends" data-step=${step.id}>${sends.map(function (x) {
      return h`<div key=${x.id} className="cm-send">
        <p className="cm-send-n"><${MC.ui.Xlink} kind="message" id=${x.id}>${x.name}<//> <span className="cm-muted">${MID}${chLabel(step.channel)} version</span></p>
        ${x.version ? h`<p className="cm-send-v">“${sampleOf(x.version, null)}”</p>` : null}
        ${MC.ui.PreviewButton ? h`<${MC.ui.PreviewButton} messageId=${x.id} channel=${step.channel} campaignId=${c.id} />` : null}
        ${p.blocks && x.blocks.length ? h`<ul className="cm-send-b">${x.blocks.map(function (b) { return h`<li key=${b.id}><span className="cm-label">${b.kind}</span> ${sampleOf(b.text, null)}</li>`; })}</ul>` : null}
      </div>`;
    })}</div>`;
  }
  /* ---- Journey editor (lane J): add, remove and reorder steps, edit each one in place, see what it does for people.
     Steps and the exit-on-order setting are local drafts until Save, which is one undoable action (campaign/setJourney). ---- */
  var JW = {
    goal: 'Reached the goal (they ordered)', finished: 'Finished the journey', dead: 'Reached a step with nowhere to go', removed: 'Their step was removed', capped: 'Hit a cap and the step was set to leave'
  };
  var JSKIP = { paused: 'That channel was paused', holdout: 'In the held-out group (never messaged)', noContent: 'No message was ready', consent: 'No consent, or unsubscribed', cap: 'Skipped (cap): a cap held the message back', preference: 'Skipped: their own topic or frequency choice' };
  var JDELAY = { cap: 'Held by a frequency or daily cap', hours: 'Waited for the send window or quiet hours', budget: 'Waited for channel budget', rest: 'Rested by Fatigue Guard', plan: 'Waited for a blackout or hold in the plan', bypass: 'Order or shipping message sent past a cap (bypass)', warmup: 'Waited for the daily email limit (warm-up or throttle)' };
  function JR() { return MC.journey; }
  function medianText(hrs) {
    if (!fin(hrs)) return 'Not enough people yet';
    if (hrs <= 0) return 'Under an hour';
    if (hrs > 720) return 'More than 30 days';
    return 'About ' + JR().duration(hrs) + ' or less';
  }
  function slugTag(v) { return String(v || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+/, '').slice(0, 24); }
  function ruleDefault(kind) {
    if (kind === 'did') return { kind: kind, event: 'order' };
    if (kind === 'consent' || kind === 'bestChannelIs') return { kind: kind, value: 'email' };
    if (kind === 'propensityAbove') return { kind: kind, value: 0.5 };
    if (kind === 'hasTag') return { kind: kind, tag: 'vip' };
    return { kind: kind };
  }
  var OWNED_OPTS = [{ value: 'email', label: 'Email' }, { value: 'sms', label: 'SMS' }, { value: 'push', label: 'Push' }];

  // Number plus unit (hours or days), reported in hours.
  function DurationField(p) {
    var NI = ui('NumberInput'), Sel = ui('Select'), Field = ui('Field'), React = R();
    var us = React.useState(p.hours % 24 === 0 ? 'days' : 'hours'), unit = us[0], setUnit = us[1];
    var shown = unit === 'days' ? p.hours / 24 : p.hours;
    var max = unit === 'days' ? Math.floor(p.max / 24) : p.max, min = unit === 'days' ? 1 : p.min;
    return h`<${Field} id=${p.id} label=${p.label} hint=${p.hint}>
      <div className="cm-dur">
        <${NI} id=${p.id} value=${Math.round(shown * 100) / 100} min=${min} max=${max} step=${1} disabled=${p.disabled}
          onChange=${function (x) { if (fin(x)) p.onChange(Math.max(p.min, Math.min(p.max, Math.round(x) * (unit === 'days' ? 24 : 1)))); }} />
        <${Sel} id=${p.id + '-unit'} label=${p.label + ' unit'} value=${unit} disabled=${p.disabled} options=${[{ value: 'hours', label: 'hours' }, { value: 'days', label: 'days' }]}
          onChange=${function (u) { setUnit(u); if (u === 'days') p.onChange(Math.max(24, Math.round(p.hours / 24) * 24)); }} />
      </div><//>`;
  }

  // One yes/no rule: what to check, and its value.
  function RuleFields(p) {
    var Sel = ui('Select'), NI = ui('NumberInput'), TI = ui('TextInput'), Field = ui('Field');
    var r = p.rule || { kind: 'opened' }, id = p.id;
    var kinds = JR().RULES.map(function (x) { return { value: x.kind, label: x.label }; });
    if (r.kind === 'bestChannel') kinds.push({ value: 'bestChannel', label: 'Best channel (one path per channel)' });
    return h`<div className="cm-rule">
      <${Field} id=${id + '-kind'} label=${p.label || 'Check'}>
        <${Sel} id=${id + '-kind'} value=${r.kind} options=${kinds} disabled=${p.disabled || r.kind === 'bestChannel'}
          onChange=${function (k) { p.onChange(ruleDefault(k)); }} /><//>
      ${r.kind === 'did' ? h`<${Field} id=${id + '-ev'} label="What they did">
        <${Sel} id=${id + '-ev'} value=${r.event} disabled=${p.disabled} options=${Object.keys(JR().EVENT_DID).map(function (k) { return { value: k, label: JR().EVENT_DID[k][0].toUpperCase() + JR().EVENT_DID[k].slice(1) }; })}
          onChange=${function (v) { p.onChange({ kind: 'did', event: v }); }} /><//>` : null}
      ${r.kind === 'consent' || r.kind === 'bestChannelIs' ? h`<${Field} id=${id + '-ch'} label="Channel">
        <${Sel} id=${id + '-ch'} value=${r.value} disabled=${p.disabled} options=${OWNED_OPTS} onChange=${function (v) { p.onChange({ kind: r.kind, value: v }); }} /><//>` : null}
      ${r.kind === 'propensityAbove' ? h`<${Field} id=${id + '-pv'} label="Minimum likelihood to buy (%)">
        <${NI} id=${id + '-pv'} value=${Math.round((r.value || 0) * 100)} min=${1} max=${99} step=${1} disabled=${p.disabled}
          onChange=${function (x) { if (fin(x)) p.onChange({ kind: 'propensityAbove', value: Math.max(1, Math.min(99, Math.round(x))) / 100 }); }} /><//>` : null}
      ${r.kind === 'hasTag' ? h`<${Field} id=${id + '-tg'} label="Tag" hint="Tags are added by an Update profile step.">
        <${TI} id=${id + '-tg'} value=${r.tag || ''} disabled=${p.disabled} onChange=${function (v) { p.onChange({ kind: 'hasTag', tag: slugTag(v) }); }} /><//>` : null}
    </div>`;
  }

  function StepFacts(p) {
    var st = p.stats || EMPTY_OBJ, s = p.step, D = ui('Details') || (MC.ui && MC.ui.Details);
    function list(map, words) {
      var ks = Object.keys(map || EMPTY_OBJ).filter(function (k) { return map[k] > 0; }).sort();
      return ks.length ? h`<ul className="cm-facts">${ks.map(function (k) { return h`<li key=${k}><span className="num">${num(map[k])}</span> ${words[k] || k}</li>`; })}</ul>` : null;
    }
    var why = list(st.why, JW), skip = list(st.skip, JSKIP), delay = list(st.delay, JDELAY);
    var split = null;
    if (st.branchPct && (s.type === 'split' || s.type === 'branch' || s.type === 'waitUntil')) {
      split = h`<ul className="cm-facts">${JR().edges(s).filter(function (e) { return fin(st.branchPct[e.key]); }).map(function (e) {
        return h`<li key=${e.key}><span className="num">${pct(st.branchPct[e.key], 0)}</span> ${e.label}</li>`; })}</ul>`;
    }
    return h`<div className="cm-step-facts">
      <p className="cm-step-live num"><strong>${num(st.inStep || 0)}</strong> in this step${MID}<strong>${num(st.converted || 0)}</strong> ordered here</p>
      ${D ? h`<${D} id="cmp-step-more" summary="More about this step">
        <dl className="cm-dl">
          <dt>Entered</dt><dd className="num">${num(st.entered || 0)}</dd>
          <dt>Left without ordering</dt><dd className="num">${num(st.dropped || 0)}</dd>
          ${s.type !== 'entry' && s.type !== 'exit' ? h`<dt>Typical time here</dt><dd>${medianText(st.medianH)}</dd>` : null}
          ${s.type === 'send' ? h`<dt>Sent today</dt><dd className="num">${num(st.sentToday || 0)}</dd>` : null}
        </dl>
        ${split ? h`<p className="cm-label">Where people went</p>${split}` : null}
        ${why ? h`<p className="cm-label">Why people left from here</p>${why}` : null}
        ${skip ? h`<p className="cm-label">Skipped this step</p>${skip}` : null}
        ${delay ? h`<p className="cm-label">Held back, then sent</p>${delay}` : null}
      <//>` : null}
    </div>`;
  }

  function Journey(p) {
    var React = R();
    var c = p.campaign, J = JR();
    var H = MC.hooks || {};
    var steps0 = c.journey && c.journey.steps ? c.journey.steps : EMPTY;
    var draft = H.useDraft ? H.useDraft(steps0) : { value: steps0, set: function () {}, dirty: false };
    var exitDraft = H.useDraft ? H.useDraft(!!(c.journey && c.journey.exitOnOrder)) : { value: false, set: function () {}, dirty: false };
    var ss = React.useState(null), selId = ss[0], setSel = ss[1];
    var es = React.useState(null), msg = es[0], setMsg = es[1];
    var statsSel = React.useCallback(function (w) { return call('journeyStats', w, c.id) || EMPTY_OBJ; }, [c.id]);
    var stats = useSel(statsSel) || EMPTY_OBJ;
    var sumSel = React.useCallback(function (w) { return call('journeySummary', w, c.id) || EMPTY_OBJ; }, [c.id]);
    var summary = useSel(sumSel) || EMPTY_OBJ;
    var FD = chart('FlowDiagram');
    var readOnly = c.status === 'completed';
    var live = c.status === 'live' || c.status === 'paused';
    var list = draft.value || EMPTY;
    var tags = React.useMemo(function () {
      var out = {};
      list.forEach(function (s) {
        if (s.type !== 'send' || !s.channel) return;
        var hr = c.sendHour && c.sendHour[s.channel], base = c.ctl && c.ctl.sendHour ? c.ctl.sendHour[s.channel] : hr;
        if (hr === 'adaptive') out[s.id] = { agentId: 'sendtime', text: 'Adaptive send time' };
        else if (hr !== undefined && base !== undefined && hr !== base) out[s.id] = { agentId: 'sendtime', text: 'Send-Time Tuner: ' + hourLabel(hr) };
      });
      return out;
    }, [draft.value, c.sendHour, c.ctl]);
    var sel = list.filter(function (s) { return s.id === selId; })[0] || null;
    var Chip = MC.ui && MC.ui.ConflictChip;
    var NI = ui('NumberInput'), Field = ui('Field'), Sel = ui('Select'), TI = ui('TextInput'), Check = ui('Checkbox');
    var variants = useSel(React.useCallback(function (w) { return w.variants; }, []));
    var Panel = ui('Panel');
    var dirty = draft.dirty || exitDraft.dirty;
    var vs = variants && variants.byId ? Object.keys(variants.byId).map(function (k) { return variants.byId[k]; }).filter(function (v) { return v.campaignId === c.id && v.status !== 'retired'; }) : EMPTY;
    var check = React.useMemo(function () {
      return J.validate(list, { channels: c.channels, hasContent: function (ch) { return vs.some(function (v) { return v.channel === ch; }); } });
    }, [draft.value, c.channels, variants]);

    function setSteps(fn) { draft.set(function (l) { return fn(l); }); }
    function patchStep(id, patch) { setSteps(function (l) { return l.map(function (s) { return s.id === id ? Object.assign({}, s, patch) : s; }); }); }
    function mapStep(id, fn) { setSteps(function (l) { return l.map(function (s) { return s.id === id ? fn(s) : s; }); }); }
    var mvSt = React.useState(false), moveRemoved = mvSt[0], setMoveRemoved = mvSt[1];   // Phase 7 N5: move people off removed steps instead of letting them leave
    function save() {
      var r = dispatch('campaign/setJourney', { id: c.id, steps: draft.value, exitOnOrder: !!exitDraft.value, moveRemoved: moveRemoved ? true : undefined });
      if (r.ok) { if (draft.commit) draft.commit(); if (exitDraft.commit) exitDraft.commit(); setMsg({ tone: 'good', text: 'Journey saved.' }); }
      else setMsg({ tone: 'crit', text: r.error || 'Couldn’t save the journey.' });
    }
    function discard() { if (draft.reset) draft.reset(); if (exitDraft.reset) exitDraft.reset(); setMsg(null); }
    function addStep(type, fromId, key) {
      var id = J.nextId(list), ch = (c.channels || []).filter(isOwned)[0] || 'email';
      var src = fromId ? list.filter(function (s) { return s.id === fromId; })[0] : list.filter(function (s) { return s.type === 'entry'; })[0];
      var k = key || (src && J.edges(src)[0] ? J.edges(src)[0].key : 'next');
      setSteps(function (l) { return J.insertOn(l, src ? src.id : fromId, k, J.newStep(type, id, null, { channel: ch })); });
      setSel(id); setMsg(null);
    }
    function removeSel() { if (!sel) return; var id = sel.id; setSteps(function (l) { return J.removeStep(l, id); }); setSel(null); }
    var stepOpts = [{ value: '', label: 'Leave the journey' }].concat(list.filter(function (s) { return s.type !== 'entry' && (!sel || s.id !== sel.id); })
      .map(function (s) { return { value: s.id, label: J.title(s) + (s.type === 'exit' ? '' : '') }; }));
    var addOpts = J.TYPES.map(function (x) { return { value: x.type, label: x.label }; });

    function edgeRows() {
      return h`<div className="cm-edges"><p className="cm-label">Where people go next</p>${J.edges(sel).map(function (e) {
        return h`<div key=${e.key} className="cm-edge">
          <${Field} id=${'cmp-edge-' + e.key} label=${e.label || 'Next'}>
            <${Sel} id=${'cmp-edge-' + e.key} value=${e.to || ''} options=${stepOpts} disabled=${readOnly}
              onChange=${function (v) { mapStep(sel.id, function (s) { return J.setEdge(s, e.key, v); }); }} /><//>
          ${readOnly ? null : h`<${Sel} id=${'cmp-edge-add-' + e.key} size="sm" label=${'Add a step after ' + (e.label || 'this step')} value="" placeholder="Add a step here…" allowEmpty=${true}
            options=${addOpts.filter(function (o) { return o.value !== 'exit'; })} onChange=${function (v) { if (v) addStep(v, sel.id, e.key); }} />`}
        </div>`;
      })}</div>`;
    }

    function typeFields() {
      var s = sel, out = [];
      if (s.type === 'send') {
        out.push(h`<${Field} key="ch" id="cmp-step-ch" label="Channel">
          <${Sel} id="cmp-step-ch" value=${s.channel} options=${OWNED_OPTS} disabled=${readOnly} onChange=${function (v) { patchStep(s.id, { channel: v }); }} /><//>`);
        out.push(h`<${StepSends} key="sends" campaign=${c} step=${s} />`);
        // Phase 7 N5: what this step does with someone who is at a cap
        if (isOwned(s.channel)) out.push(h`<${Field} key="oncap" id="cmp-step-oncap" label="If they have hit a cap" hint=${MC.guardrails.ON_CAP.filter(function (o) { return o.id === MC.guardrails.onCapOf(s); })[0].plain}>
          <${Sel} id="cmp-step-oncap" value=${MC.guardrails.onCapOf(s)} disabled=${readOnly} options=${MC.guardrails.ON_CAP.map(function (o) { return { value: o.id, label: o.label }; })}
            onChange=${function (v) { patchStep(s.id, { onCap: v === 'wait' ? undefined : v }); }} /><//>`);
        var hr = c.sendHour ? c.sendHour[s.channel] : undefined;
        out.push(h`<dl key="d" className="cm-dl">
          ${isOwned(s.channel) ? h`<dt>Send time</dt><dd>${hourLabel(hr)}${tags[s.id] ? h` <${AgentNote} text=${tags[s.id].text} />` : null}</dd>` : null}
          <dt>Variants</dt><dd>${vs.filter(function (v) { return v.channel === s.channel; }).length ? vs.filter(function (v) { return v.channel === s.channel; }).map(function (v) { return v.name; }).join(', ') : 'None yet'}</dd>
        </dl>`);
      } else if (s.type === 'wait') {
        out.push(h`<${DurationField} key=${'w' + s.id} id="cmp-step-wait" label="Wait" hint="Between 1 hour and 30 days." hours=${s.waitH} min=${1} max=${720} disabled=${readOnly}
          onChange=${function (x) { patchStep(s.id, { waitH: x }); }} />`);
      } else if (s.type === 'waitUntil') {
        var u = s.until || { kind: 'event', event: 'order' }, uv = u.kind === 'hour' ? 'hour' : 'event:' + u.event;
        out.push(h`<${Field} key="u" id="cmp-step-until" label="Wait until">
          <${Sel} id="cmp-step-until" value=${uv} disabled=${readOnly} options=${[{ value: 'event:order', label: 'They place an order' }, { value: 'event:open', label: 'They open a message' }, { value: 'event:click', label: 'They click a message' }, { value: 'hour', label: 'A time of day' }]}
            onChange=${function (v) { patchStep(s.id, { until: v === 'hour' ? { kind: 'hour', hour: 9 } : { kind: 'event', event: v.slice(6) } }); }} /><//>`);
        if (u.kind === 'hour') out.push(h`<${Field} key="hr" id="cmp-step-hour" label="Time of day" hint="Uses the workspace clock.">
          <${Sel} id="cmp-step-hour" value=${String(u.hour)} disabled=${readOnly} options=${Array.from({ length: 24 }, function (_, i) { return { value: String(i), label: J.hourWord(i) }; })}
            onChange=${function (v) { patchStep(s.id, { until: { kind: 'hour', hour: +v } }); }} /><//>`);
        out.push(h`<${DurationField} key=${'m' + s.id} id="cmp-step-max" label="Longest wait" hint=${u.kind === 'hour' ? 'Ends at the time of day, or here, whichever is first.' : 'If it hasn’t happened by then, people take the “Timed out” path.'} hours=${s.maxH} min=${1} max=${720} disabled=${readOnly}
          onChange=${function (x) { patchStep(s.id, { maxH: x }); }} />`);
      } else if (s.type === 'decide') {
        out.push(h`<${RuleFields} key="rule" id="cmp-step-rule" rule=${s.rule} disabled=${readOnly} onChange=${function (r) { patchStep(s.id, { rule: r }); }} />`);
        if (fin(stats[s.id] && stats[s.id].yesPct)) out.push(h`<p key="yn" className="cm-muted cm-small num">Yes ${pct(stats[s.id].yesPct, 0)} ${MID} No ${pct(stats[s.id].noPct, 0)}</p>`);
      } else if (s.type === 'branch') {
        (s.cases || []).forEach(function (cs, i) {
          out.push(h`<fieldset key=${cs.id} className="cm-case"><legend>Rule ${i + 1}</legend>
            <${Field} id=${'cmp-case-l-' + cs.id} label="Name"><${TI} id=${'cmp-case-l-' + cs.id} value=${cs.label || ''} disabled=${readOnly}
              onChange=${function (v) { mapStep(s.id, function (x) { var n = J.clone(x); n.cases[i].label = v; return n; }); }} /><//>
            <${RuleFields} id=${'cmp-case-r-' + cs.id} label="If they" rule=${cs.rule} disabled=${readOnly}
              onChange=${function (r) { mapStep(s.id, function (x) { var n = J.clone(x); n.cases[i].rule = r; return n; }); }} />
            ${readOnly || (s.cases || []).length < 2 ? null : h`<${Btn} kind="ghost" size="sm" id=${'cmp-case-rm-' + cs.id} onClick=${function () { mapStep(s.id, function (x) { var n = J.clone(x); n.cases.splice(i, 1); return n; }); }}>Remove this rule<//>`}
          </fieldset>`);
        });
        if (!readOnly && (s.cases || []).length < 6) out.push(h`<${Btn} key="addc" kind="secondary" size="sm" id="cmp-case-add" onClick=${function () {
          mapStep(s.id, function (x) { var n = J.clone(x), k = 1; while (n.cases.some(function (q) { return q.id === 'c' + k; })) k++; n.cases.push({ id: 'c' + k, label: 'Rule ' + (n.cases.length + 1), rule: { kind: 'clicked' }, next: x.else }); return n; });
        }}>Add a rule<//>`);
        out.push(h`<p key="note" className="cm-muted cm-small">The first rule that fits decides the path.</p>`);
      } else if (s.type === 'split') {
        var tot = (s.split || []).reduce(function (a, b) { return a + (b.pct || 0); }, 0);
        (s.split || []).forEach(function (b, i) {
          out.push(h`<fieldset key=${b.id} className="cm-case"><legend>Path ${i + 1}</legend>
            <${Field} id=${'cmp-sp-l-' + b.id} label="Name"><${TI} id=${'cmp-sp-l-' + b.id} value=${b.label || ''} disabled=${readOnly}
              onChange=${function (v) { mapStep(s.id, function (x) { var n = J.clone(x); n.split[i].label = v; return n; }); }} /><//>
            <${Field} id=${'cmp-sp-p-' + b.id} label="Share of people (%)"><${NI} id=${'cmp-sp-p-' + b.id} value=${b.pct} min=${1} max=${99} step=${1} disabled=${readOnly}
              onChange=${function (v) { if (fin(v)) mapStep(s.id, function (x) { var n = J.clone(x); n.split[i].pct = Math.max(1, Math.min(99, Math.round(v))); return n; }); }} /><//>
            ${readOnly || (s.split || []).length < 3 ? null : h`<${Btn} kind="ghost" size="sm" id=${'cmp-sp-rm-' + b.id} onClick=${function () { mapStep(s.id, function (x) { var n = J.clone(x); n.split.splice(i, 1); return n; }); }}>Remove this path<//>`}
          </fieldset>`);
        });
        out.push(h`<p key="tot" className=${cx('cm-small num', tot === 100 ? 'cm-muted' : 'cm-warn-text')}>Total ${tot}%${tot === 100 ? '' : ' (must be 100%)'}</p>`);
        if (!readOnly) out.push(h`<div key="spb" className="cm-row">
          ${(s.split || []).length < 5 ? h`<${Btn} kind="secondary" size="sm" id="cmp-sp-add" onClick=${function () {
            mapStep(s.id, function (x) { var n = J.clone(x), k = 1; while (n.split.some(function (q) { return q.id === 'p' + k; })) k++; n.split.push({ id: 'p' + k, label: 'Path ' + (n.split.length + 1), pct: 1, next: n.split[0].next }); return n; });
          }}>Add a path<//>` : null}
          <${Btn} kind="ghost" size="sm" id="cmp-sp-even" onClick=${function () {
            mapStep(s.id, function (x) { var n = J.clone(x), q = Math.floor(100 / n.split.length); n.split.forEach(function (b, i) { b.pct = i === 0 ? 100 - q * (n.split.length - 1) : q; }); return n; });
          }}>Make them even<//></div>`);
        out.push(h`<p key="note" className="cm-muted cm-small">Each person always lands on the same path. Nothing is random per run.</p>`);
      } else if (s.type === 'update') {
        out.push(h`<${Field} key="op" id="cmp-step-op" label="What to do">
          <${Sel} id="cmp-step-op" value=${s.op} disabled=${readOnly} options=${[{ value: 'tag', label: 'Add a tag' }, { value: 'untag', label: 'Remove a tag' }]} onChange=${function (v) { patchStep(s.id, { op: v }); }} /><//>`);
        out.push(h`<${Field} key="tag" id="cmp-step-tag" label="Tag" hint="Lowercase letters, numbers and dashes. Later steps can check it.">
          <${TI} id="cmp-step-tag" value=${s.tag || ''} disabled=${readOnly} onChange=${function (v) { patchStep(s.id, { tag: slugTag(v) }); }} /><//>`);
      }
      return out;
    }

    function inspector() {
      if (!sel) return h`<p className="cm-muted">Select a step to see and change its settings.</p>`;
      var st = stats[sel.id] || {}, rows = [];
      rows.push(h`<p key="k" className="cm-label">${J.kicker(sel)}</p>`);
      rows.push(h`<h3 key="t" className="cm-h3">${J.title(sel)}</h3>`);
      rows.push(h`<${StepFacts} key="facts" step=${sel} stats=${st} />`);
      if (sel.type !== 'entry') rows.push(h`<${Field} key="lb" id="cmp-step-label" label="Name"><${TI} id="cmp-step-label" value=${sel.label || ''} disabled=${readOnly} onChange=${function (v) { patchStep(sel.id, { label: v }); }} /><//>`);
      rows = rows.concat(typeFields());
      if (MC.views.chxStepFields && ['goal', 'best', 'engage', 'sync', 'webhook'].indexOf(sel.type) >= 0) rows.push(h`<${MC.views.chxStepFields} key="chx" step=${sel} campaign=${c} readOnly=${readOnly} patch=${function (pt) { patchStep(sel.id, pt); }} />`);   /* P8-F */
      if (sel.type !== 'exit') rows.push(h`<div key="edges">${edgeRows()}</div>`);
      if (!readOnly && sel.type !== 'entry') {
        rows.push(h`<div key="mv" className="cm-row cm-step-actions">
          <${Btn} kind="ghost" size="sm" id="cmp-step-up" disabled=${!J.canMoveEarlier(list, sel.id)} onClick=${function () { setSteps(function (l) { return J.moveEarlier(l, sel.id); }); }}>Move earlier<//>
          <${Btn} kind="ghost" size="sm" id="cmp-step-down" disabled=${!J.canMoveLater(list, sel.id)} onClick=${function () { setSteps(function (l) { return J.moveLater(l, sel.id); }); }}>Move later<//>
          <${Btn} kind="ghost" size="sm" id="cmp-step-remove" onClick=${removeSel}>Remove step<//>
        </div>`);
      }
      return rows;
    }

    var subLine = readOnly ? 'This campaign has ended, so its journey is read-only.'
      : (live ? 'People already inside carry on. A change applies to people when they reach that step after you save. Anyone on a step you remove leaves the journey.' : 'Select a step to change it, or add one.');
    return h`<div className="cm-journey">
      <${Panel} id="cmp-journey" title="Journey" sub=${subLine}
        actions=${readOnly ? null : h`<div className="cm-row">
          <${Btn} kind="primary" id="cmp-journey-save" disabled=${!dirty || check.errors.length > 0} onClick=${save}>Save journey<//>
          <${Btn} kind="ghost" id="cmp-journey-discard" disabled=${!dirty} onClick=${discard}>Discard<//>
        </div>`}>
        ${draft.conflict && Chip ? h`<${Chip} agentId=${agentIdOf(c.updatedBy) || 'user'} onTheirs=${draft.takeTheirs} onMine=${draft.keepMine} />` : null}
        ${msg ? h`<${Msg} text=${msg.text} tone=${msg.tone} />` : null}
        ${summary.entered > 0 ? h`<p className="cm-journey-sum num" id="cmp-journey-sum"><strong>${num(summary.entered)}</strong> people have entered${MID}<strong>${num(summary.inJourney)}</strong> still inside${MID}<strong>${num(summary.converted)}</strong> ordered</p>` : null}
        ${readOnly ? null : h`<div className="cm-journey-tools">
          <${Sel} id="cmp-journey-add" size="sm" label="Add a step" value="" placeholder="Add a step…" allowEmpty=${true} options=${addOpts}
            onChange=${function (v) { if (v) addStep(v, sel ? sel.id : null, null); }} />
          <${Check} id="cmp-journey-exit-on-order" label="People leave the journey when they order" checked=${!!exitDraft.value}
            onChange=${function (v) { exitDraft.set(!!v); }} />
        </div>`}
        ${!readOnly && MC.views.PublishGuard ? h`<${MC.views.PublishGuard} campaign=${c} steps=${draft.value} dirty=${dirty} moveRemoved=${moveRemoved} onMove=${setMoveRemoved} onShow=${function (id) { setSel(id); }} />` : null}
        ${check.errors.length || check.warnings.length ? h`<ul className="cm-checks" id="cmp-journey-checks" aria-label="Journey checks">
          ${check.errors.map(function (x, i) { return h`<li key=${'e' + i} className="is-crit"><span className="cm-label">Fix before saving</span> ${x.text}</li>`; })}
          ${check.warnings.map(function (x, i) { return h`<li key=${'w' + i} className="is-warn"><span className="cm-label">Worth a look</span> ${x.text}${x.id ? h` <button type="button" className="cm-link" onClick=${function () { setSel(x.id); }}>Show</button>` : null}</li>`; })}
        </ul>` : null}
        <div className="cm-journey-grid">
          <div className="cm-journey-flow">
            ${/* P7B-W3: the free-form canvas replaces the fixed diagram while editing; the diagram stays for ended campaigns and as a fallback */ MC.ui.JourneyCanvas && !readOnly ? h`<${MC.ui.JourneyCanvas} steps=${draft.value} stats=${stats} tags=${tags} selectedId=${selId} readOnly=${readOnly}
                comments=${MC.ui.journeyComments ? MC.ui.journeyComments(getWorld(), c.id) : null} onSelect=${function (id) { setSel(id); }} onChange=${function (ns) { setSteps(function () { return ns; }); }} />`
              : FD ? h`<${FD} steps=${draft.value} stats=${stats} tags=${tags} selectedId=${selId} onSelect=${function (id) { setSel(id); }}
                ariaLabel=${'Journey for ' + c.name} />` : h`<p className="cm-muted">The journey diagram appears once the chart library has loaded.</p>`}
          </div>
          <div className="cm-inspector" aria-live="off">${inspector()}</div>
        </div>
        ${/* P7B-W3: comments, versions, A/B test, goal and exit events, simulation */ MC.ui.JourneyDepth ? h`<${MC.ui.JourneyDepth} campaign=${c} steps=${draft.value} stats=${stats} selectedId=${selId} onSelect=${function (id) { setSel(id); }}
          onChange=${function (ns) { setSteps(function () { return ns; }); }} onRestore=${function (ns) { if (draft.reset) draft.reset(); }} />` : null}
        ${summary.entered > 0 ? h`<${MC.ui.Details} id="cmp-journey-why" summary="Why people left this journey">
          ${Object.keys(summary.why || EMPTY_OBJ).length ? h`<ul className="cm-facts">${Object.keys(summary.why).sort().map(function (k) { return h`<li key=${k}><span className="num">${num(summary.why[k])}</span> ${JW[k] || k}</li>`; })}</ul>`
            : h`<p className="cm-muted cm-small">Nobody has left yet.</p>`}
        <//>` : null}
        <section className="cm-sends-all" aria-label="What each send step delivers">
          <h3 className="cm-h3">What each step sends</h3>
          <ul className="cm-sends-list">${list.filter(function (s) { return s.type === 'send' && s.channel && c.channels.indexOf(s.channel) >= 0; }).map(function (s) {
            return h`<li key=${s.id}><button type="button" className="cm-sends-step" onClick=${function () { setSel(s.id); }}>${s.label || chLabel(s.channel)}</button><${StepSends} campaign=${c} step=${s} /></li>`;
          })}</ul>
        </section>
        ${/* Phase 4b lane G (D4): walk a person through the journey as it is on screen, and see expected counts per step */ MC.ui && MC.ui.JourneyTest ? h`<${MC.ui.Details} id="cmp-journey-test" summary="Test this journey: walk a person through it, see who reaches each step">
          <${MC.ui.JourneyTest} campaign=${c} steps=${draft.value} exitOnOrder=${!!exitDraft.value} id="cmp-journey-test-body" />
        <//>` : null}
        ${/* Phase 5 lane K (D8): who changed the journey, with restore */ ''}
        ${MC.views.History ? h`<${MC.views.History} kind="campaign" id=${c.id} facet="journey" label="Journey history" />` : null}
      <//>
    </div>`;
  }

  /* ---------------- Content ---------------- */
  function hookText(v) {
    var f = v.fields || {};
    var key = MC.copy && MC.copy.HOOK ? MC.copy.HOOK[v.channel] : null;
    return f[key] || f.subject || f.sms || f.pushTitle || f.socialHeadline || f.headline || f.body || '';
  }
  function sampleOf(text, like) {
    var K = MC.content;
    return K && K.sampleText ? K.sampleText(getWorld(), text, like) : text;
  }
  function SampleNote() { return h`<p className="cm-muted cm-small cm-sample" id="cmp-sample-note">${(MC.content && MC.content.SAMPLE_LABEL) || 'Preview as Sam (sample)'}</p>`; }

  /* P9-D (G-5): "Test this" on any channel with two or more live versions. The Experiment Lead writes the test card (split, deciding result, power)
     and saves it as a draft in Campaigns, Experiments; nothing starts until you start it there. */
  function TestThis(p) {
    var c = p.campaign, ch = p.channel, X = MC.experiments, st = R().useState(null), msg = st[0], setMsg = st[1];
    var xs = useSel(R().useCallback(function (w) { return w.experiments; }, []));
    var live = (p.variants || EMPTY).filter(function (v) { return v.status === 'live'; });
    if (!X || !has(X, 'cardFor') || !isOwned(ch) || live.length < 2) return null;
    var running = xs && xs.order ? xs.order.some(function (id) { var x = xs.byId[id]; return x && x.target && x.target.campaignId === c.id && x.target.channel === ch && (x.status === 'running' || x.status === 'draft'); }) : false;
    function go1() {
      var primary = ['click_rate', 'conversion_rate', 'open_rate'].filter(function (m) { return X.METRICS && X.METRICS[m] && X.METRICS[m].channels.indexOf(ch) >= 0; })[0] || 'click_rate';
      var card = X.cardFor(getWorld(), { campaignId: c.id, channel: ch, kind: 'variants', primary: primary });
      if (!card.ok) { setMsg({ tone: 'crit', text: card.error }); return; }
      var r = dispatch('experiment/create', card.payload);
      if (!r.ok) { setMsg({ tone: 'crit', text: r.error }); return; }
      setMsg({ tone: 'good', text: 'Experiment Lead drafted the test: ' + (card.power && card.power.ok && X.powerText ? X.powerText(card.power, primary === 'open_rate' ? 'delivered messages' : 'sends') : 'it needs more sending to plan a length.') + ' It is a draft; start it in Experiments.' });
    }
    return h`<span className="cm-testthis"><${Btn} kind="ghost" size="sm" id=${'cmp-test-' + ch} disabled=${running} onClick=${go1}>${running ? 'Test set up' : 'Test this'}<//>
      ${msg ? h`<span className=${cx('cm-small', msg.tone === 'crit' && 'cm-crit')} role="status" id=${'cmp-test-' + ch + '-msg'}>${msg.text} <${Link} onClick=${function () { setFocus({ mode: 'experiments', id: null }); }}>Open Experiments<//></span>` : null}</span>`;
  }
  function ContentTab(p) {
    var React = R();
    var c = p.campaign;
    var variants = useSel(React.useCallback(function (w) { return w.variants; }, []));
    var Ring = chart('ScoreRing');
    var list = variants && variants.byId ? Object.keys(variants.byId).sort().map(function (k) { return variants.byId[k]; })
      .filter(function (v) { return v.campaignId === c.id && v.status !== 'retired'; }) : EMPTY;
    var Panel = ui('Panel');
    return h`<div className="cm-content">
      <${SampleNote} />
      ${c.channels.map(function (ch) {
        var vs = list.filter(function (v) { return v.channel === ch; }).sort(function (a, b) { return a.name < b.name ? -1 : 1; });
        var share = (c.alloc && c.alloc[ch]) || EMPTY_OBJ;
        return h`<${Panel} key=${ch} id=${'cmp-content-' + ch} title=${chLabel(ch)}
            actions=${c.status !== 'completed' ? h`<span className="cm-row"><${TestThis} campaign=${c} channel=${ch} variants=${vs} /><${Btn} kind="ghost" size="sm" id=${'cmp-content-' + ch + '-new'} onClick=${function () { go('content', { variantId: null, channel: ch }); }}>New variant<//></span>` : null}>
          ${vs.length ? h`<ul className="cm-vlist">${vs.map(function (v) {
            var aId = agentIdOf(v.author);
            return h`<li key=${v.id} className="cm-vrow">
              ${Ring && v.predicted && fin(v.predicted.score) ? h`<${Ring} value=${v.predicted.score} size=${40} label=${'Predicted engagement ' + Math.round(v.predicted.score)} />` : h`<span className="cm-ring-empty" aria-hidden="true"></span>`}
              <div className="cm-vbody">
                <p className="cm-vtitle"><span className="cm-strong">Variant ${v.name}</span>${MID}<span className="cm-muted">${v.status === 'live' ? pct(share[v.id] || 0, 0) + ' of traffic' : v.status}</span></p>
                <p className="cm-vhook">${sampleOf(hookText(v), v) || h`<span className="cm-muted">No copy yet</span>`}</p>
                ${aId ? h`<${AgentNote} text=${'Drafted by ' + agentName(aId)} />` : null}
              </div>
              ${MC.ui.PreviewButton ? h`<${MC.ui.PreviewButton} variant=${v} channel=${v.channel} campaignId=${c.id} />` : null}
              <${Link} id=${'cmp-open-' + v.id} onClick=${function () { go('content', { variantId: v.id, channel: v.channel }); }}>Design<//>
            </li>`;
          })}</ul>` : h`<p className="cm-muted">${isOwned(ch) ? 'No variants yet. Scheduling needs at least one.' : 'No creative yet. Ads run with generic creative until you add one.'}</p>`}
        <//>`;
      })}
    </div>`;
  }

  /* ---------------- Audience ---------------- */
  var traitsCache = { key: null, value: null };
  function segTraits(w, s) {
    if (!w || !s || !MC.segments || !has(MC.segments, 'members') || !has(MC.segments, 'traits')) return null;
    var key = s.id + '|' + s.ver + '|' + (w.rev ? w.rev.segCounts : 0);
    if (traitsCache.key === key) return traitsCache.value;
    var v = null;
    try { var bits = MC.segments.members(w, s.id); v = bits ? MC.segments.traits(w, bits) : null; } catch (e) { v = null; }
    traitsCache.key = key; traitsCache.value = v;
    return v;
  }
  function AudienceTab(p) {
    var React = R();
    var c = p.campaign, tick = p.tick;
    var segments = useSel(React.useCallback(function (w) { return w.segments; }, []));
    var segRev = useSel(React.useCallback(function (w) { return w.rev ? w.rev.segCounts : 0; }, []));
    var propSel = React.useCallback(function (w) { return call('proposalsFor', w, c.id) || EMPTY; }, [c.id]);
    var props = useSel(propSel) || EMPTY;
    var ps = React.useState(c.segmentId || ''), pick = ps[0], setPick = ps[1];
    var es = React.useState(null), msg = es[0], setMsg = es[1];
    var byId = (segments && segments.byId) || EMPTY_OBJ;
    var s = byId[c.segmentId] || null;
    var tr = React.useMemo(function () { return segTraits(getWorld(), s); }, [s, segRev]);
    var Sel = ui('Select'), Field = ui('Field'), Panel = ui('Panel');
    var editable = c.status !== 'completed';
    function act(type, payload, okText) {
      var r = dispatch(type, payload);
      setMsg(r.ok ? { tone: 'good', text: okText } : { tone: 'crit', text: r.error || 'That didn’t work.' });
    }
    // Agent-held suppressions on this campaign: applied Fatigue Guard proposals with profile suppressions.
    var holds = [];
    props.forEach(function (pr) {
      if (pr.status !== 'applied' && pr.status !== 'auto') return;
      (pr.actions || EMPTY).forEach(function (a, k) {
        if (a.type === 'profiles/suppress' && a.payload && (a.payload.untilTick || 0) > tick) {
          holds.push({ key: pr.id + '-' + k, agentId: pr.agentId, channel: a.payload.channel, idx: a.payload.idx || EMPTY, until: a.payload.untilTick, title: pr.title });
        }
      });
    });
    var segOptions = (segments ? segments.order : EMPTY).map(function (id) { var x = byId[id]; return x ? { value: id, label: x.name + ' (' + num(x.count) + ')' } : null; }).filter(Boolean);
    var reach = tr && tr.reach ? tr.reach : null;
    return h`<div className="cm-audience">
      <${Panel} id="cmp-audience" title=${s ? s.name : 'No audience yet'} sub=${s ? plural(s.count, 'person', 'people') + ' today' + (c.include && c.include.length ? ', plus ' + plural(c.include.length, 'extra audience', 'extra audiences') : '') : 'Pick a audience so the campaign has someone to reach.'}>
        ${s && tr ? h`<dl className="cm-facts">
            ${reach ? ['email', 'sms', 'push', 'ads'].map(function (k) {
              return h`<div key=${k} className="cm-fact"><dt>${k === 'ads' ? 'Ads' : chLabel(k)} reach</dt><dd className="num">${num(reach[k])}</dd></div>`;
            }) : null}
            <div className="cm-fact"><dt>Likely to buy</dt><dd className="num">${pct(tr.meanProp, 0)}</dd></div>
            <div className="cm-fact"><dt>Predicted lifetime value</dt><dd className="num">${money(tr.meanLtv)}</dd></div>
          </dl>` : null}
        ${editable ? h`<div className="cm-row cm-align-end cm-gap-top">
            <${Field} id="cmp-seg-pick" label="Change segment">
              <${Sel} id="cmp-seg-pick" value=${pick} options=${segOptions} placeholder="Pick a segment" onChange=${setPick} />
            <//>
            <${Btn} kind="secondary" id="cmp-seg-apply" disabled=${!pick || pick === c.segmentId}
              onClick=${function () { act('campaign/setSegment', { id: c.id, segmentId: pick }, 'Audience updated. New members join at the start of the next day.'); }}>Use this audience<//>
            <${Link} onClick=${function () { go('audiences', { tab: 'segments', segmentId: c.segmentId }); }}>Open in Audiences<//>
          </div>` : null}
        ${msg ? h`<${Msg} text=${msg.text} tone=${msg.tone} />` : null}
      <//>
      <${MessageLoad} campaign=${c} segCount=${s ? s.count : 0} />
      ${/* Phase 4b (lane E): who gets this, and the next 14 days for this audience (js/views/eligibility.js) */ ''}
      ${MC.eligibility && c.status !== 'completed' ? h`<${Panel} id="cmp-eligibility" title="Who gets this" sub="Your audience, cut step by step down to the people who will be sent it.">
          <${MC.eligibility.Mount} part="Funnel" bare=${true} spec=${{ campaignId: c.id }} />
          ${s ? h`<${ui('Details')} id="cmp-collisions" summary="Messages in the next 14 days"><${MC.eligibility.Mount} part="Collisions" bare=${true} who=${{ segmentId: s.id }} days=${14} /><//>` : null}
        <//>` : null}
      ${(c.include || EMPTY).length ? h`<${Panel} id="cmp-include" title="Also included" sub="Extra audiences whose members join this campaign.">
          <ul className="cm-rows">${c.include.map(function (sid) {
            var x = byId[sid];
            var who = x ? agentIdOf(x.author) : null;
            return h`<li key=${sid} className="cm-rowline">
              <span>${x ? x.name : sid}</span><span className="cm-muted num">${x ? num(x.count) : ''}</span>
              ${who ? h`<${AgentNote} text=${'Suggested by ' + agentName(who)} />` : null}
              ${editable ? h`<${Link} onClick=${function () { act('campaign/include', { id: c.id, segmentId: sid, on: false }, 'Segment removed from this campaign.'); }}>Remove<//>` : null}
            </li>`;
          })}</ul>
        <//>` : null}
      <${Panel} id="cmp-suppress" title="Exclusions" sub="People here are never sent this campaign.">
        ${(c.suppress || EMPTY).length ? h`<ul className="cm-rows">${c.suppress.map(function (sid) {
          var x = byId[sid];
          return h`<li key=${sid} className="cm-rowline">
            <span>${x ? x.name : sid}</span><span className="cm-muted num">${x ? num(x.count) : ''}</span>
            ${editable ? h`<${Link} onClick=${function () { act('campaign/suppress', { id: c.id, segmentId: sid, on: false }, 'Exclusion removed.'); }}>Stop excluding<//>` : null}
          </li>`;
        })}</ul>` : h`<p className="cm-muted cm-small">No audiences excluded.</p>`}
        <h3 className="cm-h3 cm-gap-top">Held by agents</h3>
        ${holds.length ? h`<ul className="cm-rows">${holds.map(function (x) {
          return h`<li key=${x.key} className="cm-rowline">
            <${AgentNote} text=${agentName(x.agentId)} title=${x.title} />
            <span className="num">${plural(x.idx.length, 'person', 'people')} on ${chLabel(x.channel)} until ${dayShort(dayOf(x.until))}</span>
            ${editable ? h`<${Link} onClick=${function () { act('profiles/release', { channel: x.channel, idx: x.idx }, 'Released. They can receive this channel again.'); }}>Release<//>` : null}
          </li>`;
        })}</ul>` : h`<p className="cm-muted cm-small">Fatigue Guard hasn’t paused anyone on this campaign.</p>`}
      <//>
    </div>`;
  }

  /* ---------------- Budget ---------------- */
  function channelDaily(w, cid, ch) {
    var out = [], F = MC.F || { REV: 5, COST: 6 };
    var days = (w.metrics && w.metrics.days) || EMPTY;
    for (var i = 0; i < days.length; i++) {
      var cd = days[i].c && days[i].c[cid], f = cd && cd.ch && cd.ch[ch];
      if (f && f[F.COST] > 0) out.push({ spend: f[F.COST], revenue: f[F.REV] });
    }
    return out;
  }
  function BudgetTab(p) {
    var React = R();
    var c = p.campaign;
    var H = MC.hooks || {};
    var stats = useStats(c.id);
    var metricsRev = useSel(React.useCallback(function (w) { return w.rev ? w.rev.metrics : 0; }, []));
    var source = React.useMemo(function () { return Object.assign({}, c.budget.byChannel); }, [c.budget]);
    var draft = H.useDraft ? H.useDraft(source) : { value: source, set: function () {}, dirty: false };
    var es = React.useState(null), msg = es[0], setMsg = es[1];
    var curves = React.useMemo(function () {
      var w = getWorld(), out = {};
      if (!w || !MC.models || !has(MC.models, 'fitResponse')) return out;
      c.channels.forEach(function (ch) {
        if (isOwned(ch)) return;
        try { out[ch] = MC.models.fitResponse(channelDaily(w, c.id, ch)); } catch (e) { /* skip */ }
      });
      return out;
    }, [c.id, c.channels, metricsRev]);
    var NI = ui('NumberInput'), Panel = ui('Panel');
    var RC = chart('ResponseCurve');
    var editable = c.status !== 'completed';
    var total = c.channels.reduce(function (s, ch) { return s + (Number(draft.value[ch]) || 0); }, 0);
    function save() {
      var by = {};
      c.channels.forEach(function (ch) { by[ch] = Math.max(0, Number(draft.value[ch]) || 0); });
      var r = dispatch('campaign/setBudget', { id: c.id, byChannel: by });
      if (r.ok) { if (draft.commit) draft.commit(); setMsg({ tone: 'good', text: 'Budget saved.' }); }
      else setMsg({ tone: 'crit', text: r.error || 'Couldn’t save the budget.' });
    }
    var Chip = MC.ui && MC.ui.ConflictChip;
    var daysLeft = stats ? stats.daysLeft : 0;
    var paid = c.channels.filter(function (ch) { return !isOwned(ch); });
    return h`<div className="cm-budget">
      <${Panel} id="cmp-budget" title="Budget by channel" sub=${'Total ' + money(total) + (draft.dirty ? ' (unsaved)' : '') + (daysLeft > 0 ? MID + plural(daysLeft, 'day', 'days') + ' left' : '')}
        actions=${editable ? h`<div className="cm-row">
          <${Btn} kind="primary" id="cmp-budget-save" disabled=${!draft.dirty} onClick=${save}>Save budget<//>
          <${Btn} kind="ghost" id="cmp-budget-discard" disabled=${!draft.dirty} onClick=${function () { if (draft.reset) draft.reset(); setMsg(null); }}>Discard<//>
        </div>` : null}>
        ${draft.conflict && Chip ? h`<${Chip} agentId=${agentIdOf(c.updatedBy) || 'pacer'} onTheirs=${draft.takeTheirs} onMine=${draft.keepMine} />` : null}
        ${msg ? h`<${Msg} text=${msg.text} tone=${msg.tone} />` : null}
        <div className="k-scroll-x"><table className="cm-table">
          <thead><tr><th scope="col">Channel</th><th scope="col">Budget</th><th scope="col" className="is-num">Spent</th>
            ${!editable ? null : h`<th scope="col" className="is-num">Per day now</th><th scope="col" className="is-num">Next $1 returns</th>`}</tr></thead>
          <tbody>${c.channels.map(function (ch) {
            var spent = stats && stats.spentByCh ? stats.spentByCh[ch] : 0;
            var daily = stats && stats.dailyBudgetByCh ? stats.dailyBudgetByCh[ch] : null;
            var cv = curves[ch], marg = null;
            if (cv && MC.models && has(MC.models, 'marginal') && fin(daily) && daily > 0) { try { marg = MC.models.marginal(cv, daily); } catch (e) { marg = null; } }
            return h`<tr key=${ch}>
              <th scope="row">${chLabel(ch)}</th>
              <td>${editable ? h`<${NI} id=${'cmp-budget-' + ch} label=${chLabel(ch) + ' budget'} value=${draft.value[ch]} min=${0} step=${100} size="sm"
                  onChange=${function (x) { draft.set(function (d) { var n = Object.assign({}, d); n[ch] = fin(x) ? x : 0; return n; }); }} />`
                : h`<span className="num">${money(c.budget.byChannel[ch])}</span>`}</td>
              <td className="is-num num">${money(spent)}</td>
              ${!editable ? null : h`<td className="is-num num">${fin(daily) && daily > 0 ? money(daily) : DASH}</td>
              <td className="is-num num">${fin(marg) && marg >= 0.005 ? '$' + marg.toFixed(2) : 'Not measurable yet'}</td>`}
            </tr>`;
          })}</tbody>
        </table></div>
        <p className="cm-muted cm-small">Budget Pacer may move money between paid channels while keeping the total. Owned channels cost a few cents per send.</p>
      <//>
      ${paid.length && RC ? h`<${Panel} id="cmp-curves" title="Response curves" sub="Estimated daily revenue at each level of daily spend, fitted from this campaign’s results.">
          <div className="cm-curves">${paid.map(function (ch) {
            var cv = curves[ch];
            var daily = stats && stats.dailyBudgetByCh ? stats.dailyBudgetByCh[ch] : 0;
            return h`<div key=${ch} className="cm-curve"><h3 className="cm-h3">${chLabel(ch)}</h3>
              ${cv && fin(cv.A) ? h`<${RC} curve=${cv} current=${daily} height=${150} label=${chLabel(ch) + ' response curve'} />`
                : h`<p className="cm-muted cm-small">Not enough spend yet to fit a curve.</p>`}
            </div>`;
          })}</div>
        <//>` : null}
    </div>`;
  }

  /* ---------------- Activity ---------------- */
  function ActivityTab(p) {
    var React = R();
    var c = p.campaign, tick = p.tick;
    var sel = React.useCallback(function (w) { return call('feed', w, { entityId: c.id }) || EMPTY; }, [c.id]);
    var feed = useSel(sel) || EMPTY;
    var hs = React.useState(false), held = hs[0], setHeld = hs[1];
    var H = MC.hooks || {};
    var fr = H.useFrozen ? H.useFrozen(feed, { key: 'id', freeze: held }) : { items: feed, pending: 0, reveal: function () {} };
    var NP = MC.ui && MC.ui.NewItemsPill;
    var Panel = ui('Panel');
    var items = fr.items.slice(0, 60);
    return h`<${Panel} id="cmp-activity" title="Activity" sub="Everything you and the agents changed on this campaign, newest first.">
      ${fr.pending > 0 ? (NP ? h`<${NP} count=${fr.pending} onClick=${fr.reveal} />` : h`<${Link} onClick=${fr.reveal}>${fr.pending} new<//>`) : null}
      ${items.length ? h`<ol className="cm-feed" onMouseEnter=${function () { setHeld(true); }} onMouseLeave=${function () { setHeld(false); }}
          onFocus=${function () { setHeld(true); }} onBlur=${function (e) { if (!e.currentTarget.contains(e.relatedTarget)) setHeld(false); }}>
        ${items.map(function (it) {
          return h`<li key=${it.id} className="cm-feed-item">
            <span className="cm-feed-when num">${rel(it.tick, tick)}</span>
            <div className="cm-feed-body">
              ${it.agentId ? h`<${AgentNote} text=${agentName(it.agentId)} />` : null}
              <p className="cm-feed-text">${it.text}</p>
              ${it.agentId && fin(it.tick) ? h`<${Link} onClick=${function () { go('agents', { tab: 'activity', agentId: it.agentId, auditId: 'run-' + it.agentId + '-' + it.tick }); }}>How it decided<//>` : null}
            </div>
          </li>`;
        })}
      </ol>` : h`<p className="cm-muted">Nothing has happened on this campaign yet.</p>`}
    <//>`;
  }

  /* ---------------- Wrap report (completed campaigns) ---------------- */
  function channelTotals(w, cid, ch) {
    var mc = MC.metrics && MC.metrics.campaign ? MC.metrics.campaign(w, cid) : null, x = mc && mc.byChannel ? mc.byChannel[ch] : null;
    return x ? { rev: x.revenue || 0, cost: x.cost || 0, sent: x.sends || 0, conv: x.conversions || 0 } : { rev: 0, cost: 0, sent: 0, conv: 0 };
  }
  // Post-campaign review (lane D): written by Insight Analyst from the campaign's own results; the Planner can start the next brief from it.
  function learnFrom(c) {
    var w = getWorld(), b = briefFromCampaign(c, false), t = todayOf(w);
    b.name = (c.name + ' follow-up').slice(0, 80);
    var len = Math.max(1, b.endDay - b.startDay);
    b.startDay = t + 2; b.endDay = b.startDay + len;
    var r = MC.launch.applyLearning(w, b, c.id);
    setBriefStore(r.brief);
    briefOwner.id = null;
    planMemo.plan = null; planMemo.key = null; planMemo.accepted = {}; planMemo.edits = {}; planMemo.regen = {};
    setFocus({ mode: 'planner', id: null });
  }
  function ReviewPanel(p) {
    var c = p.campaign, Panel = ui('Panel');
    var rv = useSel(R().useCallback(function (w) { return MC.launch && has(MC.launch, 'review') ? MC.launch.review(w, c.id) : null; }, [c.id]), function (a, b) { return JSON.stringify(a && a.text) === JSON.stringify(b && b.text) && JSON.stringify(a && a.next) === JSON.stringify(b && b.next); });
    var pub = useSel(R().useCallback(function (w) { var l = (w.insights || []).filter(function (x) { return x.key === 'review|' + c.id; })[0]; return l ? l.tick : null; }, [c.id]));
    if (!rv) return null;
    return h`<${Panel} id="cmp-wrap-review" title="What we learned" sub=${'Written by Insight Analyst' + (fin(pub) ? ', ' + dayLabel(dayOf(pub)) : '') + '.'}>
      <p className="cm-review-head">${rv.headline}</p>
      <ul className="cm-next" id="cmp-review-worked">${rv.worked.map(function (x, i) { return h`<li key=${i}>${x.text}</li>`; })}</ul>
      ${rv.next.length ? h`<p className="cm-label cm-gap-top">Next time</p><ul className="cm-next" id="cmp-review-next">${rv.next.map(function (t, i) { return h`<li key=${i}>${t}</li>`; })}</ul>` : null}
      <div className="cm-row cm-gap-top"><${Btn} kind="primary" id="cmp-review-use" onClick=${function () { learnFrom(c); }}>Use what we learned in a new brief<//></div>
    <//>`;
  }
  function WrapTab(p) {
    var React = R();
    var c = p.campaign, tick = p.tick;
    var stats = useStats(c.id);
    var metricsRev = useSel(React.useCallback(function (w) { return w.rev ? w.rev.metrics : 0; }, []));
    var chRows = React.useMemo(function () {
      var w = getWorld();
      if (!w) return EMPTY;
      return c.channels.map(function (ch) { var t = channelTotals(w, c.id, ch); t.ch = ch; t.roas = t.cost > 0 ? t.rev / t.cost : null; return t; });
    }, [c.id, c.channels, metricsRev]);
    var propSel = React.useCallback(function (w) { return call('proposalsFor', w, c.id) || EMPTY; }, [c.id]);
    var props = useSel(propSel) || EMPTY;
    var changes = props.filter(function (x) { return x.status === 'applied' || x.status === 'auto'; });
    var byAgent = {};
    changes.forEach(function (x) { byAgent[x.agentId] = (byAgent[x.agentId] || 0) + 1; });
    var topVariants = useSel(React.useCallback(function (w) {
      return c.channels.map(function (ch) { var r = call('variantStats', w, c.id, ch) || EMPTY; return r.length ? { ch: ch, v: r[0] } : null; }).filter(Boolean);
    }, [c.id, c.channels]), function (a, b) { return JSON.stringify(a) === JSON.stringify(b); }) || EMPTY;
    var segs = useSel(React.useCallback(function (w) { return w.segments; }, []));
    var seg = segs && segs.byId ? segs.byId[c.segmentId] : null;
    var liftSel = React.useCallback(function (w) { return MC.metrics && MC.metrics.lift ? MC.metrics.lift(w, { campaignId: c.id }) : null; }, [c.id]);
    var lift = useSel(liftSel);
    var Panel = ui('Panel');
    var g = (stats && stats.goal) || null;
    var actual = g ? g.value : null, target = c.goal.target;
    var hit = fin(actual) && target > 0 ? actual / target : null;
    var met = hit != null && hit >= 1;
    var spend = stats ? stats.cost : null;

    var best = chRows.filter(function (r) { return fin(r.roas) && r.cost > 0; }).sort(function (a, b) { return b.roas - a.roas; });
    var next = [];
    if (best.length > 1) next.push('Put more budget behind ' + chLabel(best[0].ch) + ', which returned ' + ratio(best[0].roas) + ' on spend, and less behind ' + chLabel(best[best.length - 1].ch) + ' at ' + ratio(best[best.length - 1].roas) + '.');
    else if (best.length === 1) next.push(chLabel(best[0].ch) + ' returned ' + ratio(best[0].roas) + ' on spend. Start the next campaign there.');
    topVariants.forEach(function (x) {
      if (x.v && x.v.sends > 200) next.push('Reuse the leading ' + chLabel(x.ch) + ' copy (variant ' + x.v.name + ') as the starting point next time.');
    });
    if (lift && lift.ready && fin(lift.liftPct)) {
      next.push(lift.liftPct > 0 ? 'Keep a holdout on the next send to this audience: the lift of ' + signedPct(lift.liftPct) + ' is the number to beat.' : 'The holdout did as well as the campaign, so test a different offer or message before sending to this audience again.');
    }
    if (seg) next.push('Reuse the “' + seg.name + '” audience, and exclude anyone who bought during the campaign.');
    if (hit != null && !met) next.push('The goal was missed by ' + goalFmt(c.goal.type, Math.max(0, target - actual), true) + '. Set the next target nearer ' + goalFmt(c.goal.type, actual, true) + ' or give it more budget.');

    return h`<div className="cm-wrap">
      <${ReviewPanel} campaign=${c} />
      <${Panel} id="cmp-wrap-goal" title="Goal vs actual" sub=${dateRange(c.startTick, c.endTick) + (fin(tick) ? MID + 'ended ' + rel(c.endTick, tick) : '')}>
        <div className="cm-figs" role="group" aria-label="Final results">
          <${Figure} label=${GOAL_LABEL[c.goal.type] || 'Result'} value=${goalFmt(c.goal.type, actual, true)} sub=${'of ' + goalFmt(c.goal.type, target, true) + ' goal'}>
            ${hit != null ? h`<${Meter} value=${actual} max=${Math.max(target, actual) * 1.05} goal=${target} tone=${met ? 'good' : 'warn'} label="Final result against goal" />` : null}
          <//>
          <${Figure} label="Goal reached" value=${hit != null ? pct(hit, 0) : DASH} sub=${hit == null ? '' : met ? 'Goal met' : 'Short of goal'} />
          <${Figure} label="Return on spend" value=${stats && fin(stats.roas) ? ratio(stats.roas) : DASH} sub=${fin(spend) ? money(spend, true) + ' spent of ' + money(c.budget.total, true) : ''} />
          ${c.goal.type === 'revenue' ? h`<${Figure} label="Conversions" value=${stats ? num(stats.conv) : DASH} sub=${stats ? num(stats.sends) + ' sends' : ''} />`
            : h`<${Figure} label="Revenue" value=${stats ? money(stats.revenue, true) : DASH} sub=${stats ? num(stats.sends) + ' sends' : ''} />`}
        </div>
      <//>
      <${Panel} id="cmp-wrap-channels" title="Channel results" sub="What each channel spent and brought in.">
        <div className="k-scroll-x"><table className="cm-table">
          <thead><tr><th scope="col">Channel</th><th scope="col" className="is-num">Spent</th><th scope="col" className="is-num">Revenue</th>
            <th scope="col" className="is-num">Return on spend</th><th scope="col" className="is-num">Orders</th></tr></thead>
          <tbody>${chRows.map(function (r) {
            return h`<tr key=${r.ch}><th scope="row">${chLabel(r.ch)}</th><td className="is-num num">${money(r.cost)}</td><td className="is-num num">${money(r.rev)}</td>
              <td className="is-num num">${fin(r.roas) ? ratio(r.roas) : DASH}</td><td className="is-num num">${num(r.conv)}</td></tr>`;
          })}</tbody>
        </table></div>
      <//>
      <div className="cm-wrap-cols">
        <${Panel} id="cmp-wrap-lift" title="Lift vs held-out customers" sub="Compared with customers held out from all messages."><${LiftCard} campaign=${c} bare=${true} /><//>
        <${Panel} id="cmp-wrap-agents" title="What agents changed" sub=${changes.length ? plural(changes.length, 'change', 'changes') + ' while it ran.' : 'Agents made no changes to this campaign.'}>
          ${changes.length ? h`<ul className="cm-rows">${Object.keys(byAgent).map(function (id) {
            return h`<li key=${id} className="cm-rowline"><${AgentNote} text=${agentName(id)} /><span className="num">${plural(byAgent[id], 'change', 'changes')}</span></li>`;
          })}</ul>
          <ol className="cm-timeline cm-gap-top">${changes.slice(0, 5).map(function (pr) {
            return h`<li key=${pr.id}><p className="cm-tl-title">${pr.title}</p><span className="cm-muted cm-small">${rel(pr.appliedTick, tick)}</span></li>`;
          })}</ol>` : null}
        <//>
      </div>
      <${Panel} id="cmp-wrap-next" title="Carry forward" sub="Suggestions for the next campaign, drawn from these results.">
        ${next.length ? h`<ul className="cm-next">${next.map(function (t, i) { return h`<li key=${i}>${t}</li>`; })}</ul>`
          : h`<p className="cm-muted cm-small">There isn’t enough data to suggest anything yet.</p>`}
        <div className="cm-row cm-gap-top"><${Btn} kind="secondary" id="cmp-wrap-duplicate" onClick=${function () { duplicateBrief(c); }}>Duplicate brief<//></div>
      <//>
    </div>`;
  }

  function Detail(p) {
    var React = R();
    var focus = p.focus || {};
    var c = useCampaign(focus.id);
    var tick = useSel(selTick) || 0;
    var ms = React.useState(null), panel = ms[0], setPanel = ms[1];
    var Tabs = ui('Tabs');
    React.useEffect(function () {
      if (focus.schedule) { setPanel('schedule'); setFocus({ schedule: false }); }
    }, [focus.schedule]);
    if (!c) {
      return h`<div className="cm-missing">
        <${Link} className="cm-back" onClick=${function () { setFocus({ mode: 'board', id: null }); }}>${LARR} Campaigns<//>
        <h1 id="page-title" tabIndex="-1" className="cm-h1">Campaign not found</h1>
        <p className="cm-muted">This item was removed (by your undo), or it never existed.</p>
      </div>`;
    }
    var rdy = readyState(c);
    var tabs = c.status === 'completed' ? [DETAIL_TABS[0], WRAP_TAB].concat(DETAIL_TABS.slice(1))
      : (c.status === 'draft' || c.status === 'scheduled') ? [DETAIL_TABS[0], Object.assign({}, READY_TAB, { count: rdy.done + '/' + rdy.total })].concat(DETAIL_TABS.slice(1)) : DETAIL_TABS;
    var wantTab = TAB_ALIAS[focus.tab] || focus.tab;
    var tab = tabs.some(function (t) { return t.id === wantTab; }) ? wantTab : 'overview';
    var body;
    if (tab === 'wrap') body = h`<${WrapTab} key=${c.id} campaign=${c} tick=${tick} />`;
    else if (tab === 'readiness') body = h`<${ReadinessTab} key=${c.id} campaign=${c} tick=${tick} />`;
    else if (tab === 'journey') body = h`<div className="cm-stack"><${Journey} key=${c.id} campaign=${c} /><h2 id="cmp-content-h" className="cm-h2 cm-gap-top">Content</h2><${ContentTab} campaign=${c} /></div>`;
    else if (tab === 'audience') body = h`<${AudienceTab} key=${c.id} campaign=${c} tick=${tick} />`;
    else if (tab === 'budget') body = h`<div className="cm-stack"><${BudgetTab} key=${c.id} campaign=${c} />${MC.views.CampaignChannels ? h`<${MC.views.CampaignChannels} key=${'ch' + c.id} campaign=${c} />` : null}${MC.views.CampaignSetup ? h`<h2 id="cmp-setup-h" className="cm-h2 cm-gap-top">Set-up</h2><${MC.views.CampaignSetup} key=${'su' + c.id} campaign=${c} />` : null}</div>`;   /* P8-F: channels and limits; P7B-W2: sending plan, languages, test, holdout, return, clone */
    else if (tab === 'activity') body = h`<${ActivityTab} campaign=${c} tick=${tick} />`;
    else body = h`<${Overview} campaign=${c} tick=${tick} />`;
    return h`<div className="cm-detail">
      <${DetailHeader} campaign=${c} tick=${tick} tab=${tab} backMode=${p.backMode}
        onSchedule=${function () { setPanel(panel === 'schedule' ? null : 'schedule'); }}
        onEdit=${function () { setPanel(panel === 'edit' ? null : 'edit'); }} />
      ${panel === 'schedule' && c.status === 'draft' ? h`<${SchedulePanel} campaign=${c} onClose=${function () { setPanel(null); }} />` : null}
      ${panel === 'edit' && c.status !== 'draft' ? h`<${EditDetails} key=${c.id} campaign=${c} onClose=${function () { setPanel(null); }} />` : null}
      <${Tabs} id="cmp-tabs" label="Campaign sections" tabs=${tabs} value=${tab} panelId="cmp-tabpanel"
        onChange=${function (t) { setFocus({ tab: t }); }} />
      <div id="cmp-tabpanel" role="tabpanel" aria-labelledby=${'cmp-tabs-' + tab} className="cm-tabpanel">${body}</div>
      ${/* Phase 7 N2 (D15): comments, mentions and agent answers on this campaign or program */ ''}
      ${MC.views.Comments ? h`<${MC.views.Comments} kind="campaign" id=${c.id} />` : null}
      ${/* Phase 5 lane K (D8): every change to this campaign, by people and agents, with restore */ ''}
      ${MC.views.History ? h`<${MC.views.History} kind="campaign" id=${c.id} label="Version history" />` : null}
    </div>`;
  }

  /* ================================================================
     Planner
     ================================================================ */
  // Survives navigation for the session (never persisted, never in the world).
  var briefOwner = { id: null };
  var planMemo = { plan: null, key: null, accepted: {}, edits: {}, regen: {}, fallback: false, draftedTick: null, trace: EMPTY };
  var SECTIONS = [
    { id: 'audience', n: 1, label: 'Audience', editable: true },
    { id: 'budget', n: 2, label: 'Channels & budget', editable: true },
    { id: 'journey', n: 3, label: 'Journey', editable: false },
    { id: 'content', n: 4, label: 'Content', editable: true },
    { id: 'forecast', n: 5, label: 'Forecast', editable: false, derived: true },
    { id: 'preflight', n: 6, label: 'Preflight checks', editable: false, derived: true }
  ];

  function plannerAvailable() {
    try { return !!(MC.runtime && has(MC.runtime, 'preview') && has(MC.runtime, 'def') && MC.runtime.def('planner')); } catch (e) { return false; }
  }
  function runPlanner(brief, regen, draftId) {
    if (!plannerAvailable()) return { plan: null, trace: EMPTY, error: null };
    try {
      var out = MC.runtime.preview('planner', { brief: clone(brief), regen: regen || {}, draftId: draftId || undefined });
      return { plan: out && out.plan ? out.plan : null, trace: (out && out.trace) || EMPTY, error: null };
    } catch (e) { return { plan: null, trace: EMPTY, error: String((e && e.message) || e) }; }
  }
  // Neutral fallback when the planner is not available: the brief as a plain draft, no recommendations.
  function basicPayload(brief) {
    var by = {}, chs = brief.channels || EMPTY, paid = chs.filter(function (ch) { return !isOwned(ch); });
    chs.forEach(function (ch) { by[ch] = 0; });
    var budget = fin(brief.budget) ? brief.budget : 0;
    if (paid.length) { var ownedShare = Math.min(budget * 0.1, 200 * (chs.length - paid.length)); chs.forEach(function (ch) { by[ch] = isOwned(ch) ? Math.round(ownedShare / Math.max(1, chs.length - paid.length)) : Math.round((budget - ownedShare) / paid.length); }); }
    else chs.forEach(function (ch) { by[ch] = Math.round(budget / Math.max(1, chs.length)); });
    var variants = [];
    if (MC.copy && has(MC.copy, 'generate')) {
      chs.forEach(function (ch) {
        try {
          var vs = MC.copy.generate({ channel: ch, tone: brief.tone, productId: brief.productFocus, offer: brief.offer, count: isOwned(ch) ? 2 : 1, seedKey: 'basic:' + brief.name + ':' + ch });
          (vs || EMPTY).forEach(function (v) { variants.push({ channel: ch, name: v.name, fields: v.fields, tone: v.tone, offer: v.offer, productId: v.productId, predicted: v.predicted }); });
        } catch (e) { /* no copy */ }
      });
    }
    return {
      campaign: {
        name: String(brief.name || '').trim(), goal: { type: brief.goal.type, target: brief.goal.target },
        startTick: tickOf(brief.startDay, 9), endTick: tickOf(brief.endDay, 0), segmentId: brief.segmentId || null,
        channels: chs.slice(), productFocus: brief.productFocus || null, tone: brief.tone, offer: brief.offer,
        budget: { total: budget, byChannel: by }, brief: clone(brief)
      },
      variants: variants
    };
  }
  // Applies the marketer's section edits to the planner's payload.
  function finalPayload(plan, edits, brief) {
    var pay = clone(plan.payload) || basicPayload(brief);
    var cp = pay.campaign || {};
    cp.brief = clone(brief);
    var aud = edits.audience;
    if (aud) {
      if (aud.segmentId) { cp.segmentId = aud.segmentId; delete pay.segment; }
      else if (aud.segment) { pay.segment = clone(aud.segment); cp.segmentId = '$1'; }
    }
    if (edits.budget) {
      var by = {}, tot = 0;
      Object.keys(edits.budget).forEach(function (ch) { by[ch] = Math.max(0, Number(edits.budget[ch]) || 0); tot += by[ch]; });
      cp.budget = { total: tot, byChannel: by };
    }
    if (edits.content && pay.variants) {
      pay.variants = pay.variants.map(function (v, k) {
        var key = v.tmpId || ('$v' + k), e = edits.content[key];
        return e ? Object.assign({}, v, { fields: Object.assign({}, v.fields, e) }) : v;
      });
    }
    pay.campaign = cp;
    return pay;
  }

  function LearnField(p) {
    var b = p.brief, Sel = ui('Select'), Field = ui('Field');
    var w = getWorld(), list = w && MC.launch && has(MC.launch, 'learnable') ? MC.launch.learnable(w) : EMPTY;
    var es = R().useState(null), said = es[0], setSaid = es[1];
    if (!list.length) return null;
    var cur = b.learnedFrom && list.some(function (x) { return x.id === b.learnedFrom; }) ? list.filter(function (x) { return x.id === b.learnedFrom; })[0] : null;
    function pick(id) {
      if (!id) { var n = Object.assign({}, b); delete n.learnedFrom; p.set(n); setSaid(null); return; }
      var r = MC.launch.applyLearning(w, b, id);
      p.set(r.brief);
      setSaid(r.said.length ? 'Changed ' + r.said.join('; ') + '.' : 'Nothing to change; the brief already matches.');
    }
    return h`<${Field} id="brief-learn" label="Use what we learned" hint="Start from a past review.">
      <${Sel} id="brief-learn" value=${cur ? cur.id : ''} options=${[{ value: '', label: 'Nothing' }].concat(list.map(function (x) { return { value: x.id, label: x.name }; }))} onChange=${pick} />
      ${cur ? h`<p className="cm-muted cm-small" id="brief-learn-said">${said ? said + ' ' : ''}${cur.review.worked[0] ? cur.review.worked[0].text : ''}</p>` : null}
    <//>`;
  }
  function BriefForm(p) {
    var b = p.brief, set = p.set, errs = p.errors || EMPTY_OBJ;
    var products = (MC.data && MC.data.PRODUCTS) || EMPTY;
    var TI = ui('TextInput'), NI = ui('NumberInput'), Sel = ui('Select'), TA = ui('TextArea'), Field = ui('Field'), Seg = MC.ui && MC.ui.Segmented, CT = MC.ui && MC.ui.ChipToggle, Det = (MC.ui && MC.ui.Details) || function (q) { return q.children; };
    var segOpts = [{ value: '', label: 'Let the planner suggest' }].concat(p.segments.map(function (s) { return { value: s.id, label: s.name + ' (' + num(s.count) + ')' }; }));
    function patch(k, v) { var n = Object.assign({}, b); n[k] = v; set(n); }
    /* P9-D (M-5, G-6): the brief starts from one sentence and one question, "What kind of send is this?"; the Campaign Manager fills in
       what the sentence said, asks the one thing it could not know, and shows holdout and rollout in the first screen. */
    var ws = R().useState(''), line = ws[0], setLine = ws[1];
    var ms = R().useState(null), heard = ms[0], setHeard = ms[1];
    /* A sentence from New > Campaign (MC.create.open('campaign', text)) fills the brief once, as if typed and understood. */
    R().useEffect(function () { var t = String(p.initialLine || '').trim(); if (t) { setLine(t); understand(t); } }, [p.initialLine]);
    /* lane Q (co-planning): the sentence fills the brief as you type, a moment after you stop. The plan preview beside the form reads the same brief. */
    R().useEffect(function () {
      var t = String(line || '').trim();
      if (t.length < 8 || !p.live) return undefined;
      var id = window.setTimeout(function () { if (lastHeard.current !== line) understand(line); }, 400);
      return function () { window.clearTimeout(id); };
    }, [line]);
    var kind = b.sendKind || 'oneoff', CB = MC.cbrief, shows = (MC.chx && has(MC.chx, 'sendKindShows')) ? MC.chx.sendKindShows(kind) : { audienceSize: true, offer: true, schedule: true, holdout: true, trigger: false };
    var kinds = (MC.chx && MC.chx.SEND_KINDS) || [{ id: 'oneoff', label: 'One-off' }, { id: 'recurring', label: 'Recurring' }, { id: 'event', label: 'Triggered by an event' }, { id: 'transactional', label: 'Transactional' }];
    var hasOwned = (b.channels || EMPTY).some(isOwned);
    function setKind(k) {
      var n = Object.assign({}, b, { sendKind: k });
      if (k === 'transactional') n.offer = 'none';
      if (k === 'transactional' || k === 'event') n.rollout = null;
      set(n);
    }
    var lastHeard = R().useRef('');
    function understand(text) {
      if (!CB || !text.trim()) return;
      lastHeard.current = text;
      var r = CB.parse(text, getWorld()), pt = r.patch || {};
      set(function (cur) {   /* lane Q: from the newest brief, so an answer you gave a moment ago is not overwritten */
        var n = Object.assign({}, cur);
        Object.keys(pt).forEach(function (k) { n[k] = pt[k]; });
        if (pt.goal) n.goal = { type: pt.goal.type, target: pt.goal.target };
        if (n.sendKind === 'transactional') n.offer = 'none';
        if (pt.holdoutPct === 0 && !n.holdoutReason) n.holdoutReason = '';
        return n;
      });
      setHeard(r);
    }
    var ROLL = [{ value: '', label: 'Send to everyone at once' }, { value: '10:24', label: 'Start with 10%, read after 24 hours, then release the rest' }, { value: '10:72', label: 'Start with 10%, read after 3 days' }, { value: '25:24', label: 'Start with 25%, read after 24 hours' }, { value: '50:24', label: 'Start with 50%, read after 24 hours' }];
    var rollVal = b.rollout ? b.rollout.pct + ':' + b.rollout.hours : '';
    if (rollVal && !ROLL.some(function (o) { return o.value === rollVal; })) ROLL.push({ value: rollVal, label: 'Start with ' + b.rollout.pct + '%, read after ' + b.rollout.hours + ' hours' });
    return h`<div className="cm-brief" id="cmp-brief">
      <div className="cm-writebrief" id="cmp-sentence">
        <label className="cm-label" htmlFor="brief-describe">What do you want to run?</label>
        <div className="cm-writebrief-row">
          <input id="brief-describe" className="k-input cm-sentence" type="text" maxLength="300" value=${line} placeholder="e.g. Email and push to gift givers, $3k, free shipping until Dec 18"
            onChange=${function (e) { setLine(e.target.value); if (p.onLine) p.onLine(e.target.value); }} onKeyDown=${function (e) { if (e.key === 'Enter') { e.preventDefault(); understand(line); } }} />
        </div>
        <p className="cm-muted cm-small" role="status" aria-live="polite" id="brief-heard">${heard ? (heard.any ? 'Understood: ' + heard.said.join('; ') + '. Check it below.' : 'I could not pick anything out of that. Try a kind of send, channels, a budget and when.') : ''}</p>
        ${heard && heard.question ? h`<p className=${cx('cm-ask', p.inlineAsk && 'k-sr')} id="brief-ask"><strong>Campaign Manager asks:</strong> ${heard.question}</p>` : null}
      </div>
      <${Det} id="cmp-details" className="cm-details" summary="Details: kind of send, audience, budget, dates, channels" open=${!!(p.showErrors && Object.keys(errs).length)}>
      <div className="cm-brief cm-brief-details">
      <div className="cm-field-plain" id="cmp-kind">
        <span className="cm-label" id="brief-kind-label">What kind of send is this?</span>
        ${Seg ? h`<${Seg} id="brief-kind" label="What kind of send is this?" size="sm" value=${kind} onChange=${setKind}
            options=${kinds.map(function (k) { return { value: k.id, label: k.label }; })} />` : null}
        <p className="cm-muted cm-small" id="brief-kind-says">${CB ? CB.kindsText(kind) : ''}</p>
      </div>
      ${(b.channels || EMPTY).some(function (c) { return c === 'social' || c === 'web'; }) && kind !== 'transactional' && MC.chx && MC.chx.OBJECTIVES ? h`<div className="cm-form-grid" id="cmp-paid">
        <${Field} id="brief-objective" label="What the ads are for" hint=${'Ad sets need about ' + ((MC.chx.LEARN && MC.chx.LEARN.needed) || 50) + ' results to learn.'}>
          <${Sel} id="brief-objective" value=${b.objective || 'sales'} options=${Object.keys(MC.chx.OBJECTIVES).map(function (k) { return { value: k, label: MC.chx.OBJECTIVES[k] }; })} onChange=${function (v) { patch('objective', v); }} />
        <//>
      </div>` : null}
      ${shows.holdout ? h`<div className="cm-form-grid" id="cmp-measure">
        <${Field} id="brief-hold" label="Held out, never messaged (%)" hint="5 to 10 is usual." error=${p.showErrors ? errs.holdout : null}>
          <${NI} id="brief-hold" value=${fin(b.holdoutPct) ? b.holdoutPct : 5} min=${0} max=${30} step=${1} onChange=${function (v) { patch('holdoutPct', fin(v) ? v : 0); }} />
        <//>
        ${fin(b.holdoutPct) && Math.round(b.holdoutPct) === 0 ? h`<${Field} id="brief-hold-why" label="Why no holdout?" hint="It is recorded in Activity.">
          <${TI} id="brief-hold-why" value=${b.holdoutReason || ''} maxLength=${200} onChange=${function (v) { patch('holdoutReason', v); }} />
        <//>` : null}
        ${hasOwned && kind !== 'event' ? h`<${Field} id="brief-rollout" label="Rollout" hint="A small group first; you release the rest.">
          <${Sel} id="brief-rollout" value=${rollVal} options=${ROLL} onChange=${function (v) { patch('rollout', v ? { pct: +v.split(':')[0], hours: +v.split(':')[1] } : null); }} />
        <//>` : null}
      </div>` : null}
      <${Field} id="brief-name" label="Campaign name" error=${p.showErrors ? errs.name : null}>
        <${TI} id="brief-name" value=${b.name} maxLength=${80} placeholder="e.g. Cyber Monday follow-up" onChange=${function (v) { patch('name', v); }} />
      <//>
      <div className="cm-form-grid">
        <${Field} id="brief-goal" label="Goal">
          <${Sel} id="brief-goal" value=${b.goal.type} options=${GOALS.map(function (g) { return { value: g, label: GOAL_LABEL[g] }; })}
            onChange=${function (v) { patch('goal', { type: v, target: b.goal.target }); }} />
        <//>
        <${Field} id="brief-target" label=${b.goal.type === 'revenue' ? 'Target revenue ($)' : 'Target ' + (GOAL_NOUN[b.goal.type] || '')} error=${p.showErrors ? errs.target : null}>
          <${NI} id="brief-target" value=${b.goal.target} min=${1} step=${b.goal.type === 'revenue' ? 1000 : 10} onChange=${function (v) { patch('goal', { type: b.goal.type, target: fin(v) ? v : 0 }); }} />
        <//>
      </div>
      <div className="cm-form-grid">
        <${Field} id="brief-product" label="Product focus">
          <${Sel} id="brief-product" value=${b.productFocus || ''} options=${[{ value: '', label: 'Whole catalog' }].concat(products.map(function (x) { return { value: x.id, label: x.name }; }))}
            onChange=${function (v) { patch('productFocus', v || null); }} />
        <//>
        <${Field} id="brief-segment" label="Audience">
          <${Sel} id="brief-segment" value=${b.segmentId || ''} options=${segOpts} onChange=${function (v) { patch('segmentId', v || null); }} />
        <//>
      </div>
      <div className="cm-form-grid cm-form-grid-3">
        <${Field} id="brief-budget" label="Budget ($)" error=${p.showErrors ? errs.budget : null}>
          <${NI} id="brief-budget" value=${b.budget} min=${0} step=${500} onChange=${function (v) { patch('budget', fin(v) ? v : 0); }} />
        <//>
        <${Field} id="brief-start" label="Start" error=${p.showErrors ? errs.dates : null}>
          <${TI} id="brief-start" type="date" value=${ymd(b.startDay)} onChange=${function (v) { var d = dayOfYmd(v); if (d !== null) patch('startDay', d); }} />
        <//>
        <${Field} id="brief-end" label="End">
          <${TI} id="brief-end" type="date" value=${ymd(b.endDay)} onChange=${function (v) { var d = dayOfYmd(v); if (d !== null) patch('endDay', d); }} />
        <//>
      </div>
      <fieldset className="cm-fieldset">
        <legend className="cm-label">Channels</legend>
        <div className="cm-chips">${chAll().map(function (ch) {
          var on = b.channels.indexOf(ch) >= 0;
          function toggle() { patch('channels', on ? b.channels.filter(function (x) { return x !== ch; }) : chAll().filter(function (x) { return x === ch || b.channels.indexOf(x) >= 0; })); }
          return CT ? h`<${CT} key=${ch} id=${'brief-ch-' + ch} label=${chLabel(ch)} checked=${on} onChange=${toggle} />`
            : h`<label key=${ch} className="cm-check"><input type="checkbox" id=${'brief-ch-' + ch} checked=${on} onChange=${toggle} /> ${chLabel(ch)}</label>`;
        })}</div>
        ${p.showErrors && errs.channels ? h`<p className="cm-msg is-crit">${errs.channels}</p>` : null}
      </fieldset>
      <div className="cm-field-plain">
          <span className="cm-label" id="brief-tone-label">Tone</span>
          ${Seg ? h`<${Seg} id="brief-tone" label="Tone" size="sm" value=${b.tone} onChange=${function (v) { patch('tone', v); }}
              options=${TONES.map(function (t) { return { value: t, label: toneLabel(t) }; })} />`
            : h`<${Sel} id="brief-tone" value=${b.tone} options=${TONES.map(function (t) { return { value: t, label: toneLabel(t) }; })} onChange=${function (v) { patch('tone', v); }} />`}
      </div>
      ${shows.offer ? h`<${Field} id="brief-offer" label="Offer">
        <${Sel} id="brief-offer" value=${b.offer} options=${OFFERS.map(function (o) { return { value: o, label: offerLabel(o) }; })} onChange=${function (v) { patch('offer', v); }} />
      <//>`: null}
      <${LearnField} brief=${b} set=${set} />
      <${Field} id="brief-notes" label="Notes for the planner" hint="Optional.">
        <${TA} id="brief-notes" value=${b.notes || ''} rows=${2} maxLength=${400} onChange=${function (v) { patch('notes', v); }} />
      <//>
      </div>
      <//>
    </div>`;
  }

  function SectionActions(p) {
    var sec = p.section;
    if (sec.derived) return null;
    return h`<div className="cm-sec-actions">
      <${Btn} size="sm" kind=${p.accepted ? 'secondary' : 'secondary'} id=${'plan-' + sec.id + '-accept'} icon=${p.accepted ? 'check' : null}
        aria-pressed=${p.accepted ? 'true' : 'false'} onClick=${p.onAccept}>${p.accepted ? 'Accepted' : 'Accept'}<//>
      ${p.canRegen ? h`<${Btn} size="sm" kind="ghost" id=${'plan-' + sec.id + '-regen'} onClick=${p.onRegen}>Regenerate<//>` : null}
      ${sec.editable ? h`<${Btn} size="sm" kind="ghost" id=${'plan-' + sec.id + '-edit'} aria-pressed=${p.editing ? 'true' : 'false'} onClick=${p.onEdit}>${p.editing ? 'Done' : 'Edit'}<//>` : null}
    </div>`;
  }

  function PlanSection(p) {
    var sec = p.section;
    return h`<section className=${cx('cm-sec', p.accepted && 'is-accepted')} id=${'plan-' + sec.id} aria-labelledby=${'plan-' + sec.id + '-title'}>
      <header className="cm-sec-head">
        <h3 className="cm-sec-title" id=${'plan-' + sec.id + '-title'}><span className="cm-sec-n num">${sec.n}</span>${sec.label}</h3>
        <${SectionActions} ...${p} />
      </header>
      <div className="cm-sec-body">${p.children}</div>
    </section>`;
  }

  function PlanAudience(p) {
    var a = p.data || {}, opts = a.options || EMPTY, edit = p.edit;
    var chosenIdx = 0;
    if (edit) opts.forEach(function (o, i) { if ((edit.segmentId && o.segmentId === edit.segmentId) || (!edit.segmentId && edit.name === o.name)) chosenIdx = i; });
    else if (a.chosen != null) chosenIdx = typeof a.chosen === 'number' ? a.chosen : Math.max(0, opts.map(function (o) { return o.segmentId; }).indexOf(a.chosen));
    var cur = opts[chosenIdx];
    if (!opts.length) return h`<p className="cm-muted">No audience options came back for this brief.</p>`;
    if (p.editing) {
      return h`<fieldset className="cm-fieldset"><legend className="cm-label">Pick an audience</legend>
        <ul className="cm-options">${opts.map(function (o, i) {
          var id = 'plan-aud-' + i;
          return h`<li key=${id}><label className="cm-option" htmlFor=${id}>
            <input type="radio" name="plan-aud" id=${id} checked=${i === chosenIdx} onChange=${function () { p.onEdit({ segmentId: o.segmentId || null, segment: o.segment || null, name: o.name }); }} />
            <span><span className="cm-strong">${o.name}</span> <span className="cm-muted num">${num(o.reach)} reachable${fin(o.meanProp) ? MID + pct(o.meanProp, 0) + ' likely to buy' : ''}</span>
              ${o.why ? h`<span className="cm-option-why">${o.why}</span>` : null}</span>
          </label></li>`;
        })}</ul></fieldset>`;
    }
    return h`<div>
      <p><span className="cm-strong">${cur.name}</span> <span className="cm-muted num">${num(cur.reach)} reachable${fin(cur.meanProp) ? MID + pct(cur.meanProp, 0) + ' likely to buy' : ''}</span></p>
      ${cur.why ? h`<p className="cm-why">${cur.why}</p>` : null}
      ${opts.length > 1 ? h`<p className="cm-muted cm-small">${opts.length - 1} other ${opts.length === 2 ? 'option' : 'options'} ranked lower. Edit to compare.</p>` : null}
    </div>`;
  }

  function PlanBudget(p) {
    var b = p.data || {}, by = p.edit || b.byChannel || EMPTY_OBJ;
    var chs = Object.keys(by);
    var tot = chs.reduce(function (s, ch) { return s + (Number(by[ch]) || 0); }, 0);
    var AB = MC.ui && MC.ui.AllocationBar;
    var NI = ui('NumberInput');
    var whyBy = {};
    (b.why || EMPTY).forEach(function (x) { whyBy[x.ch] = x; });
    var showMarg = chs.some(function (ch) { return whyBy[ch] && fin(whyBy[ch].marginal) && whyBy[ch].marginal >= 0.005; });   // Round 7: no "Next $1 returns $0.00" column when nothing is measurable
    return h`<div>
      ${b.line ? h`<p className="cm-why" id="plan-split-line">${b.line}</p>` : null}
      ${AB && tot > 0 ? h`<${AB} parts=${chs.map(function (ch) { return { key: ch, label: chLabel(ch), share: (Number(by[ch]) || 0) / tot }; })} />` : null}
      <table className="cm-table cm-gap-top"><thead><tr><th scope="col">Channel</th><th scope="col" className="is-num">Budget</th>
        <th scope="col" className="is-num">Expected return</th>${showMarg ? h`<th scope="col" className="is-num">Next $1 returns</th>` : null}</tr></thead>
        <tbody>${chs.map(function (ch) {
          var w = whyBy[ch] || {};
          return h`<tr key=${ch}><th scope="row">${chLabel(ch)}</th>
            <td className="is-num">${p.editing && NI ? h`<${NI} id=${'plan-budget-' + ch} label=${chLabel(ch) + ' budget'} size="sm" value=${by[ch]} min=${0} step=${100}
                onChange=${function (v) { var n = Object.assign({}, by); n[ch] = fin(v) ? v : 0; p.onEdit(n); }} />` : h`<span className="num">${money(by[ch])}</span>`}</td>
            <td className="is-num num">${fin(w.roas) ? ratio(w.roas) : DASH}</td>
            ${showMarg ? h`<td className="is-num num">${fin(w.marginal) && w.marginal >= 0.005 ? '$' + w.marginal.toFixed(2) : 'Not measurable yet'}</td>` : null}</tr>`;
        })}</tbody>
        <tfoot><tr><th scope="row">Total</th><td className="is-num num">${money(tot)}</td><td></td>${showMarg ? h`<td></td>` : null}</tr></tfoot>
      </table>
    </div>`;
  }

  function PlanContent(p) {
    var ct = p.data || {}, vs = ct.variants || EMPTY, edits = p.edit || EMPTY_OBJ;
    var Ring = chart('ScoreRing');
    var TI = ui('TextInput');
    var hookKey = function (v) { return (MC.copy && MC.copy.HOOK && MC.copy.HOOK[v.channel]) || 'subject'; };
    return h`<ul className="cm-vlist">${vs.map(function (v, k) {
      var key = v.tmpId || ('$v' + k), hk = hookKey(v);
      var text = edits[key] && edits[key][hk] != null ? edits[key][hk] : (v.fields && v.fields[hk]) || '';
      var share = ct.alloc && ct.alloc[v.channel] ? ct.alloc[v.channel][key] : null;
      return h`<li key=${key} className="cm-vrow">
        ${Ring && v.predicted && fin(v.predicted.score) ? h`<${Ring} value=${v.predicted.score} size=${36} label=${'Predicted engagement ' + Math.round(v.predicted.score)} />` : h`<span className="cm-ring-empty" aria-hidden="true"></span>`}
        <div className="cm-vbody">
          <p className="cm-vtitle"><span className="cm-strong">${chLabel(v.channel)} ${v.name}</span>${fin(share) ? h`<span className="cm-muted">${MID + pct(share, 0)} of traffic</span>` : null}</p>
          ${p.editing && TI ? h`<${TI} id=${'plan-copy-' + k} label=${chLabel(v.channel) + ' ' + v.name + ' ' + hk} value=${text} maxLength=${160}
              onChange=${function (val) { var n = Object.assign({}, edits); n[key] = Object.assign({}, n[key]); n[key][hk] = val; p.onEdit(n); }} />`
            : h`<p className="cm-vhook">${text}</p>`}
        </div>
      </li>`;
    })}</ul>`;
  }

  function PlanForecast(p) {
    var f = p.data || {};
    var LC = chart('LineChart');
    var goal = p.brief.goal;
    var pts = (f.daily || EMPTY);
    var series = [{ id: 'f', label: 'Expected per day', points: pts.map(function (d) { return { x: d.day, y: d.mean }; }), dashed: true }];
    var band = { points: pts.map(function (d) { return { x: d.day, lo: d.lo, hi: d.hi }; }) };
    var unit = goal.type === 'revenue';
    return h`<div>
      <p className="cm-forecast-head num">Expected ${unit ? '' : (GOAL_NOUN[goal.type] || '') + ' '}<strong>${goalFmt(goal.type, f.lo, true)}${DASH}${goalFmt(goal.type, f.hi, true)}</strong>
        <span className="cm-muted"> against a goal of ${goalFmt(goal.type, goal.target, true)}</span></p>
      ${LC && pts.length > 1 ? h`<${LC} series=${series} band=${band} height=${160} xFormat=${dayShort} yFormat=${unit ? 'moneyCompact' : 'int'} ariaLabel="Forecast per day" noTable=${false} />` : null}
    </div>`;
  }

  /* ================================================================
     Lane Q: co-planning. As you write the brief the plan fills in beside it, and the Campaign Manager asks the one thing it still needs.
     The rules brain answers at once from the same planner the Draft plan button uses (MC.runtime.preview, nothing is saved); when Claude is on, Sonnet
     writes the one-sentence read-back and the numbers in it are checked against the preview. Replay never sees this: it is a screen, not state.
     ================================================================ */
  function dayText(d) { try { return dayShort(d); } catch (e) { return 'day ' + d; } }
  function previewOf(brief, draftId) {
    var b = Object.assign({}, brief, { name: String(brief.name || '').trim() || 'Draft' });
    if (Object.keys(briefErrors(b)).length) return null;
    var out = runPlanner(b, {}, draftId);
    return out && out.plan ? out.plan : null;
  }
  function coplanOf(brief, line, answered, w, plan) {
    var CB = MC.cbrief, r = CB && line.trim() ? CB.parse(line, w) : { said: [], question: null };
    var segs = w && w.segments ? w.segments : null, seg = brief.segmentId && segs ? segs.byId[brief.segmentId] : null, sec = plan && plan.sections ? plan.sections : null;
    var aud = sec && sec.audience ? sec.audience : null, chosen = aud && aud.options && aud.options.length ? aud.options[typeof aud.chosen === 'number' ? aud.chosen : 0] : null;
    var lines = [];
    lines.push({ label: 'Kind', value: CB ? CB.kindsText(brief.sendKind || 'oneoff').replace(/\.$/, '') : 'One send' });
    lines.push({ label: 'Channels', value: (brief.channels || EMPTY).map(chLabel).join(', ') || 'None yet' });
    lines.push({ label: 'Audience', value: seg ? seg.name + ' (' + num(seg.count) + (seg.count === 1 ? ' person)' : ' people)') : (chosen ? chosen.name + ' (' + num(chosen.reach) + ' reachable), my pick' : 'I will pick the best one') });
    var bl = { label: 'Budget', value: fin(brief.budget) && brief.budget > 0 ? money(brief.budget) : 'Not set' };
    /* round 5 (finding 5): a budget that breaks the daily cap is said so, in red, with the one tap that fixes it */
    var capD = w && w.guardrails && w.guardrails.maxDailySpend ? w.guardrails.maxDailySpend : 2500, nDays = fin(brief.startDay) && fin(brief.endDay) ? Math.max(1, brief.endDay - brief.startDay + 1) : 0;
    if (nDays && fin(brief.budget) && brief.budget / nDays > capD + 0.5) {
      var fitDays = Math.ceil(brief.budget / capD);
      bl.tone = 'crit'; bl.value = money(brief.budget) + ' over ' + plural(nDays, 'day', 'days') + ' is ' + money(Math.round(brief.budget / nDays)) + ' a day, over your ' + money(capD) + ' daily cap';
      bl.fixes = [{ label: 'Lower to ' + money(capD * nDays), patch: { budget: capD * nDays } }, { label: 'Run ' + fitDays + ' days', patch: { endDay: brief.startDay + fitDays - 1 } }];
    }
    lines.push(bl);
    if (fin(brief.startDay) && fin(brief.endDay)) lines.push({ label: 'When', value: dayText(brief.startDay) + ' to ' + dayText(brief.endDay) });
    var f = sec && sec.forecast;
    if (f && fin(f.lo) && fin(f.hi) && brief.goal) lines.push({ label: 'Expected', value: goalFmt(brief.goal.type, f.lo, true) + DASH + goalFmt(brief.goal.type, f.hi, true) + ' against a goal of ' + goalFmt(brief.goal.type, brief.goal.target, true) });
    // the one question: what the sentence could not say, unless it has been answered
    var q = null;
    if (line.trim() && r.question) {
      var key = /budget/i.test(r.question) ? 'budget' : 'channels';
      if (!answered[key]) q = key === 'budget'
        ? { key: key, text: r.question, options: [{ label: '$2,000', patch: { budget: 2000 } }, { label: '$4,000', patch: { budget: 4000 } }, { label: '$8,000', patch: { budget: 8000 } }] }
        : { key: key, text: r.question, options: [{ label: 'Email', patch: { channels: ['email'] } }, { label: 'Email and text', patch: { channels: ['email', 'sms'] } }, { label: 'Email, text and push', patch: { channels: ['email', 'sms', 'push'] } }] };
    }
    var read = f && fin(f.lo) && fin(f.hi) && brief.goal ? 'At this size I expect ' + goalFmt(brief.goal.type, f.lo, true) + ' to ' + goalFmt(brief.goal.type, f.hi, true) + (brief.goal.type === 'revenue' ? ' in revenue' : '') + '.' : (r.said && r.said.length ? 'I need a little more to plan this.' : 'Tell me what you want to run.');
    return { said: r.said || EMPTY, lines: lines, question: q, read: read, hasPlan: !!plan };
  }
  function CoPlan(p) {
    var T = MC.threads, w = getWorld(), Btn = ui('Button'), ps = R().useState(null), polish = ps[0], setPolish = ps[1];
    var plan = R().useMemo(function () { return previewOf(p.brief, p.draftId); }, [briefKey(p.brief), p.draftId]);
    var cop = R().useMemo(function () { return coplanOf(p.brief, p.line, p.answered, w, plan); }, [briefKey(p.brief), p.line, p.answered, plan]);
    // Sonnet reads the plan back in one sentence, after you stop typing for a moment. Every number it uses must be in the preview.
    R().useEffect(function () {
      setPolish(null);
      if (!T || !T.claudeOn || !T.claudeOn() || !p.line.trim() || !MC.ai || !MC.ai.context) return undefined;
      var dead = false, id = window.setTimeout(function () {
        var built;
        try { built = MC.ai.context.forTask(w, 'Say, in one plain sentence, what you would plan from the brief and what you still need to know. Use only numbers from the facts below. Facts: ' + cop.read + ' ' + cop.lines.map(function (l) { return l.label + ': ' + l.value; }).join('. '), { facts: { body: cop.read } }, p.line); } catch (e) { return; }
        Promise.resolve(MC.ai.call({ system: built.system, user: built.user, schema: { type: 'object', additionalProperties: false, required: ['say'], properties: { say: { type: 'string' } } }, kind: 'task', name: 'plan:coplan', model: T.SONNET, maxTokens: 300, timeoutMs: 20000 })).then(function (res) {
          if (dead || !res || !res.ok || !res.data || typeof res.data.say !== 'string') return;
          var ok = false; try { ok = MC.ask && MC.ask._guard && MC.ask._guard(getWorld(), { text: res.data.say }, built.ground, 'planner'); } catch (e2) { ok = false; }
          if (ok) { setPolish(res.data.say.trim().slice(0, 300)); if (MC.ai.noteRun) MC.ai.noteRun('task'); }
        }, function () { /* the rules sentence stays */ });
      }, 1200);
      return function () { dead = true; window.clearTimeout(id); };
    }, [p.line, cop.read]);
    return h`<div className="cop" id="cmp-coplan" aria-live="polite" data-has-plan=${cop.hasPlan ? '1' : '0'}>
      <h3 className="cop-h">${cop.hasPlan ? 'Your plan so far' : 'What I understood'}</h3>
      ${cop.said.length ? h`<ul className="cop-said" aria-label="What I understood">${cop.said.map(function (x, i) { return h`<li key=${i}>${x}</li>`; })}</ul>` : null}
      <p className="cop-read" id="cmp-coplan-read">${polish || cop.read}</p>
      <dl className="pp">${cop.lines.map(function (l, i) { return h`<div key=${i} className=${l.tone === 'crit' ? 'is-crit r5b-crit' : ''}><dt>${l.label}</dt><dd>${l.value}${l.fixes && Btn ? h`<span className="cp-acts r5b-fixes">${l.fixes.map(function (f) { return h`<${Btn} key=${f.label} kind="secondary" size="sm" onClick=${function () { p.onAnswer('budgetcap', f.patch); }}>${f.label}<//>`; })}</span>` : null}</dd></div>`; })}</dl>
      ${cop.question ? h`<div className="cop-ask" id="cmp-coplan-ask" role="group" aria-label="One question">
        <p><strong>Campaign Manager asks:</strong> ${cop.question.text}</p>
        <div className="cp-acts">${cop.question.options.map(function (o) { return Btn ? h`<${Btn} key=${o.label} kind="secondary" size="sm" onClick=${function () { p.onAnswer(cop.question.key, o.patch); }}>${o.label}<//>` : null; })}</div></div>` : null}
      <p className="cop-note">${polish ? 'Written by Claude, numbers checked. ' : ''}This updates as you type. Nothing is saved until you draft the plan.</p>
    </div>`;
  }

  function PlannerView(p) {
    var React = R();
    var focus = p.focus || {};
    var draftId = focus.id || null;
    var w0 = getWorld();
    var stored = useUiSel(function (s) { return s.plannerBrief; });
    var draftCampaign = useCampaign(draftId);
    var segments = useSel(React.useCallback(function (w) { return w.segments; }, []));
    var tick = useSel(selTick) || 0;
    var bs = React.useState(function () {
      // A stored brief belongs to the plan it was written for (new plan or a specific draft).
      if (stored && briefOwner.id === draftId) return clone(stored);
      planMemo.plan = null; planMemo.key = null; planMemo.accepted = {}; planMemo.edits = {}; planMemo.regen = {}; planMemo.fallback = false;
      briefOwner.id = draftId;
      var c0 = draftId && w0 && w0.campaigns ? w0.campaigns.byId[draftId] : null;
      var b0 = c0 ? briefFromCampaign(c0) : defaultBrief(w0);
      setTimeout(function () { setBriefStore(b0); }, 0);
      return b0;
    }), brief = bs[0], setBriefSt = bs[1];
    var ps = React.useState(planMemo), memo = ps[0], setMemoSt = ps[1];
    var lms = React.useState(''), liveMsg = lms[0], setLiveMsg = lms[1];
    var es = React.useState(null), msg = es[0], setMsg = es[1];
    var lls = React.useState(''), liveLine = lls[0], setLiveLine = lls[1], ans = React.useState({}), answered = ans[0], setAnswered = ans[1];
    var vs = React.useState(false), showErrors = vs[0], setShowErrors = vs[1];
    var eds = React.useState(null), editing = eds[0], setEditing = eds[1];
    var cs = React.useState(false), confirmDiscard = cs[0], setConfirmDiscard = cs[1];
    function setMemo(patch) { Object.assign(planMemo, patch); setMemoSt(Object.assign({}, planMemo)); }
    var briefRef = React.useRef(brief); briefRef.current = brief;
    function setBrief(b) { var nb = typeof b === 'function' ? b(briefRef.current) : b; briefRef.current = nb; setBriefSt(nb); setBriefStore(nb); }
    var segList = segments ? segments.order.map(function (id) { return segments.byId[id]; }).filter(Boolean) : EMPTY;
    var errs = briefErrors(brief);
    var valid = !Object.keys(errs).length;
    var key = briefKey(brief);
    var outOfDate = !!(memo.key && memo.key !== key);
    var plan = memo.plan;
    var hasResult = !!(plan || memo.fallback);
    var available = plannerAvailable();

    function draft(regen) {
      setShowErrors(true);
      if (!valid) { setMsg({ tone: 'crit', text: 'Fix the highlighted fields first.' }); return; }
      var r = regen || {};
      var out = runPlanner(brief, r, draftId);
      if (out.error) { setMsg({ tone: 'crit', text: 'The planner couldn’t draft this brief: ' + out.error }); }
      else setMsg(null);
      var keepAccepted = regen ? memo.accepted : {};
      var keepEdits = regen ? memo.edits : {};
      setMemo({ plan: out.plan, trace: out.trace, key: key, regen: r, fallback: !out.plan, accepted: keepAccepted, edits: keepEdits, draftedTick: tick });
      setEditing(null);
      setLiveMsg(out.error ? 'Couldn’t draft the plan.' : (out.plan ? 'Plan drafted. Review each part on the right.' : 'Draft ready. Save it as a draft campaign.'));
    }
    function regenSection(id) {
      var r = Object.assign({}, memo.regen); r[id] = (r[id] || 0) + 1;
      var acc = Object.assign({}, memo.accepted); delete acc[id];
      var ed = Object.assign({}, memo.edits); delete ed[id];
      Object.assign(planMemo, { accepted: acc, edits: ed });
      setMemoSt(Object.assign({}, planMemo));
      var out = runPlanner(brief, r, draftId);
      setMemo({ plan: out.plan || memo.plan, trace: out.trace || memo.trace, regen: r, accepted: acc, edits: ed });
    }
    function toggleAccept(id) { var a = Object.assign({}, memo.accepted); a[id] = !a[id]; setMemo({ accepted: a }); }
    function setEdit(id, v) { var e = Object.assign({}, memo.edits); e[id] = v; var a = Object.assign({}, memo.accepted); delete a[id]; setMemo({ edits: e, accepted: a }); }
    function reset() {
      setMemo({ plan: null, key: null, accepted: {}, edits: {}, regen: {}, fallback: false, trace: EMPTY, draftedTick: null });
      setBriefStore(null);
    }
    function discard() { reset(); setFocus({ mode: draftId ? 'detail' : 'board', id: draftId }); }
    function create() {
      setShowErrors(true);
      if (!valid) { setMsg({ tone: 'crit', text: 'Fix the highlighted fields first.' }); return; }
      var pay = plan ? finalPayload(plan, memo.edits, brief) : basicPayload(brief);
      var r;
      if (draftId) r = dispatch('campaign/applyPlan', Object.assign({ id: draftId }, pay));
      else r = dispatch('campaign/create', pay);
      if (!r.ok) { setMsg({ tone: 'crit', text: r.error || 'Couldn’t save the plan.' }); return; }
      var id = draftId || (r.created ? r.created[pay.segment ? 1 : 0] : null);
      /* P9-D: the send kind, holdout and rollout asked for on the first screen are logged actions on the new draft (each with its own Undo) */
      if (id && MC.cbrief) MC.cbrief.extras(brief, id, getWorld()).forEach(function (x) { dispatch(x.type, x.payload); });
      reset();
      if (id) setFocus({ mode: 'detail', id: id, tab: 'overview' }); else setFocus({ mode: 'board', id: null });
    }

    var Panel = ui('Panel');
    var IC = MC.ui && MC.ui.InlineConfirm;
    var sections = plan && plan.sections ? plan.sections : null;
    var editableIds = SECTIONS.filter(function (s) { return !s.derived; }).map(function (s) { return s.id; });
    var toReview = sections ? editableIds.filter(function (id) { return !memo.accepted[id]; }).length : 0;
    var FD = chart('FlowDiagram');
    var GL = MC.ui && MC.ui.GuardrailList;
    var preflightItems = sections && sections.preflight ? (sections.preflight.items || EMPTY) : EMPTY;
    var pfFails = preflightItems.filter(function (x) { return x.status === 'fail' || x.pass === false && x.blocking; }).length;
    var title = draftId && draftCampaign ? 'Plan: ' + draftCampaign.name : 'New campaign plan';
    var finalLabel = draftId ? 'Save plan to draft' : 'Create draft campaign';

    function sectionBody(sec) {
      var d = sections[sec.id];
      if (sec.id === 'audience') return h`<${PlanAudience} data=${d} edit=${memo.edits.audience} editing=${editing === 'audience'} onEdit=${function (v) { setEdit('audience', v); }} />`;
      if (sec.id === 'budget') return h`<${PlanBudget} data=${d} edit=${memo.edits.budget} editing=${editing === 'budget'} onEdit=${function (v) { setEdit('budget', v); }} />`;
      if (sec.id === 'journey') return d && d.steps && FD ? h`<div className="cm-plan-flow"><${FD} steps=${d.steps} compact=${true} ariaLabel="Planned journey" /></div>` : h`<p className="cm-muted">No journey in this plan.</p>`;
      if (sec.id === 'content') return h`<${PlanContent} data=${d} edit=${memo.edits.content} editing=${editing === 'content'} onEdit=${function (v) { setEdit('content', v); }} />`;
      if (sec.id === 'forecast') return h`<${PlanForecast} data=${d} brief=${brief} />`;
      if (sec.id === 'preflight') return h`<div><${Collisions} campaignId=${draftId} id="plan-collisions" />${GL ? h`<${GL} items=${preflightItems.map(function (x) { return Object.assign({ blocking: x.status === 'fail' }, x); })} ariaLabel="Preflight checks" />` : null}</div>`;
      return null;
    }

    var right;
    if (!hasResult && liveLine.trim().length >= 3) {
      right = h`<${CoPlan} brief=${brief} line=${liveLine} draftId=${draftId} answered=${answered} onAnswer=${function (key, patchObj) { var a = Object.assign({}, answered); a[key] = true; setAnswered(a); setBrief(function (cur) { return Object.assign({}, cur, patchObj); }); }} />`;
    } else if (!hasResult) {
      right = h`<div className="cm-plan-empty">
        <p className="cm-plan-empty-title">${available ? 'Your plan appears here' : 'Plan by hand'}</p>
        <p className="cm-muted">${available
          ? 'Add a name, goal and budget, then Draft plan.'
          : 'The Campaign Manager isn’t available right now. Fill in the brief and save it as a draft campaign; you can finish the details by hand.'}</p>
        <p className="cm-label" id="plan-examples-label">Or start from an example</p>
        <div className="cm-examples" role="group" aria-labelledby="plan-examples-label">
          ${BRIEF_EXAMPLES.map(function (ex) {
            return h`<button key=${ex.label} type="button" className="cm-example" onClick=${function () { var pt = MC.cbrief ? MC.cbrief.parse(ex.say, getWorld()).patch : {}; setBrief(Object.assign(defaultBrief(w0), ex.patch, pt, { name: ex.patch.name || pt.name, goal: ex.patch.goal || pt.goal || defaultBrief(w0).goal })); setShowErrors(false); setLiveMsg('Filled in the brief from the example “' + ex.label + '”.'); }}>${ex.label}</button>`;
          })}
        </div>
      </div>`;
    } else if (!sections) {
      right = h`<div className="cm-plan-empty">
        <p className="cm-plan-empty-title">No recommendations for this brief</p>
        <p className="cm-muted">The Campaign Manager isn’t available right now, so this draft will use your brief as written: an even budget split, a standard journey for the goal and starter copy for each channel. Every part stays editable after you save it.</p>
      </div>`;
    } else {
      right = h`<div className="cm-plan">
        <p className="cm-plan-summary">
          ${'Drafted from your brief ' + (fin(memo.draftedTick) ? rel(memo.draftedTick, tick) : '') + MID + '6 sections' + MID}
          ${toReview ? plural(toReview, 'part', 'parts') + ' to review' : 'All parts accepted'}
        </p>
        ${outOfDate ? h`<div className="cm-outdated" role="status">
            <${Pill} tone="warn">Plan is out of date<//><span className="cm-muted">Your brief changed.</span>
            <${Link} id="plan-refresh" onClick=${function () { draft(null); }}>Refresh plan<//>
          </div>` : null}
        ${SECTIONS.map(function (sec) {
          return h`<${PlanSection} key=${sec.id} section=${sec} accepted=${!!memo.accepted[sec.id]} editing=${editing === sec.id}
              canRegen=${available && !sec.derived}
              onAccept=${function () { toggleAccept(sec.id); }} onRegen=${function () { regenSection(sec.id); }}
              onEdit=${function () { setEditing(editing === sec.id ? null : sec.id); }}>
            ${sectionBody(sec)}
          <//>`;
        })}
        ${memo.trace && memo.trace.length ? h`<details className="cm-trace" id="plan-trace">
            <summary>How this plan was made</summary>
            <ol>${memo.trace.map(function (t, i) {
              return h`<li key=${i}>${t.text || t.summary || t.title || ''}${t.rows && t.rows.length ? h`<ul className="cm-trace-rows">${t.rows.map(function (r, j) {
                return h`<li key=${j}>${r.label != null ? r.label : ''}${r.value != null ? ': ' + r.value : ''}</li>`;
              })}</ul>` : null}</li>`;
            })}</ol>
          </details>` : null}
      </div>`;
    }

    return h`<div className="cm-planner">
      <p className="k-sr" role="status" aria-live="polite" id="plan-live">${liveMsg}</p>
      <header className="cm-detail-head">
        <${Link} className="cm-back" id="cmp-back" onClick=${function () { setFocus({ mode: draftId ? 'detail' : 'board', id: draftId }); }}>${LARR} ${draftId ? 'Back to draft' : 'Campaigns'}<//>
        <div className="cm-detail-titlerow">
          <div className="cm-detail-titles">
            <h1 id="page-title" tabIndex="-1" className="cm-h1">${title}</h1>
            
          </div>
          <div className="cm-row cm-detail-actions">
            ${!confirmDiscard ? h`<${Btn} kind="ghost" id="plan-discard" onClick=${function () { setConfirmDiscard(true); }}>Discard brief<//>` : null}
            <${Btn} kind=${hasResult ? 'primary' : 'secondary'} id="plan-create" disabled=${!hasResult || outOfDate} onClick=${create}>${finalLabel}<//>
          </div>
        </div>
        ${confirmDiscard && IC ? h`<${IC} id="plan-discard-confirm" tone="crit" message="Discard this brief and plan?" confirmLabel="Discard" cancelLabel="Keep editing"
            onConfirm=${function () { setConfirmDiscard(false); discard(); }} onCancel=${function () { setConfirmDiscard(false); }} />` : null}
        ${msg ? h`<${Msg} text=${msg.text} tone=${msg.tone} />` : null}
      </header>
      <div className="cm-plan-grid">
        <${Panel} id="cmp-brief-panel" title="Brief" className="cm-plan-left">
          <${BriefForm} initialLine=${focus.brief || ''} brief=${brief} set=${setBrief} segments=${segList} errors=${errs} showErrors=${showErrors} onLine=${setLiveLine} live=${true} inlineAsk=${!hasResult && liveLine.trim().length >= 3} />
          <div className="cm-row cm-gap-top">
            <${Btn} kind=${hasResult ? 'secondary' : 'primary'} id="plan-draft" onClick=${function () { draft(null); }}>${hasResult ? 'Redraft plan' : 'Draft plan'}<//>
          </div>
        <//>
        <${Panel} id="cmp-plan-panel" title="Plan draft" className="cm-plan-right">${right}<//>
      </div>
    </div>`;
  }

  /* ================================================================
     View
     ================================================================ */
  var MODES = [{ id: 'board', label: 'Board' }, { id: 'list', label: 'List' }, { id: 'calendar', label: 'Calendar' }, { id: 'always', label: 'Always-on' }, { id: 'experiments', label: 'Experiments' } /* P8-A: tests are set up here; Results reads them */, { id: 'offers', label: 'Offers' }, { id: 'rules', label: 'Templates & rules' } /* P7B-W2 */];
  var lastIndexMode = 'board';

  /* The Always-on tab (js/views/programs.js, css/views/programs.css) loads the first time it opens. */
  var programsLoad = null;
  function loadPrograms() {
    if (MC.views.programs) return Promise.resolve();
    if (programsLoad) return programsLoad;
    var q = '?v=' + encodeURIComponent(MC.BUILD || '0');
    programsLoad = Promise.all([
      new Promise(function (ok, bad) { var sc = document.createElement('script'); sc.src = 'js/views/programs.js' + q; sc.onload = ok; sc.onerror = function () { programsLoad = null; bad(new Error('Could not load Always-on')); }; document.body.appendChild(sc); }),
      new Promise(function (ok) { var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'css/views/programs.css' + q; l.onload = ok; l.onerror = ok; document.head.appendChild(l); })
    ]);
    return programsLoad;
  }
  /* The Offers tab (js/views/offers.js, css/views/offers.css) loads the first time it opens. */
  var offersLoad = null;
  function loadOffers() {
    if (MC.views.offers) return Promise.resolve();
    if (offersLoad) return offersLoad;
    var q = '?v=' + encodeURIComponent(MC.BUILD || '0');
    offersLoad = Promise.all([
      new Promise(function (ok, bad) { var sc = document.createElement('script'); sc.src = 'js/views/offers.js' + q; sc.onload = ok; sc.onerror = function () { offersLoad = null; bad(new Error('Could not load Offers')); }; document.body.appendChild(sc); }),
      new Promise(function (ok) { var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'css/views/offers.css' + q; l.onload = ok; l.onerror = ok; document.head.appendChild(l); })
    ]);
    return offersLoad;
  }
  function OffersTab() {
    var st = R().useState(!!MC.views.offers), ready = st[0], setReady = st[1], er = R().useState(null);
    R().useEffect(function () { if (!ready) loadOffers().then(function () { setReady(true); }, function (e) { er[1](String(e.message || e)); }); }, [ready]);
    if (er[0]) return h`<p className="cm-muted" role="alert">${er[0]}</p>`;
    if (!ready) return h`<p className="cm-muted">Loading offers${ELL}</p>`;
    var V = MC.views.offers;
    return h`<${V} />`;
  }
  function AlwaysOnTab() {
    var st = R().useState(!!MC.views.programs), ready = st[0], setReady = st[1], er = R().useState(null);
    R().useEffect(function () { if (!ready) loadPrograms().then(function () { setReady(true); }, function (e) { er[1](String(e.message || e)); }); }, [ready]);
    if (er[0]) return h`<p className="cm-muted" role="alert">${er[0]}</p>`;
    if (!ready) return h`<p className="cm-muted">Loading always-on programs${ELL}</p>`;
    var V = MC.views.programs;
    return h`<${V} />`;
  }

  function Index(p) {
    var mode = p.mode;
    var rows = useSel(selRows) || EMPTY;
    var tick = useSel(selTick) || 0;
    var Tabs = ui('Tabs');
    var camps = useSel(selCampaigns);
    var cById = (camps && camps.byId) || EMPTY_OBJ;
    function isProg(r) { var cc = cById[r.id]; return !!(cc && cc.program); }
    // Same groups as the board: dated live campaigns match the Live column; always-on programs are counted apart.
    var live = rows.filter(function (r) { return r.status === 'live' && !isProg(r); }).length;
    var onAlways = rows.filter(function (r) { return r.status === 'live' && isProg(r); }).length;
    var next = rows.filter(function (r) { return r.status === 'scheduled'; }).sort(function (a, b) { return a.startTick - b.startTick; })[0];
    var running = rows.filter(function (r) { return r.status === 'live'; });
    var best = running.filter(function (r) { return r.goal && r.goal.target > 0 && !isProg(r); }).sort(function (a, b) { return b.goal.value / b.goal.target - a.goal.value / a.goal.target; })[0];
    var sub = !rows.length ? 'No campaigns yet. Plan one to start.'
      : (running.length ? num(running.length) + ' running' : 'Nothing running')
        + (best ? '; ' + best.name + ' is closest to goal' : '')
        + (next ? '; ' + next.name + ' starts ' + rel(next.startTick, tick) : '') + '.';
    var body = mode === 'list' ? h`<${ListMode} />` : mode === 'calendar' ? h`<${CalendarMode} />` : mode === 'always' ? h`<${AlwaysOnTab} />` : mode === 'offers' ? h`<${OffersTab} />` : mode === 'experiments' && MC.views.experiments ? h`<${MC.views.experiments} author=${true} />` : mode === 'rules' && MC.views.CampaignRules ? h`<${MC.views.CampaignRules} />` : h`<${Board} />`;
    return h`<div className="cm-index">
      <header className="cm-head">
        <div className="cm-head-titles">
          <h1 id="page-title" tabIndex="-1" className="cm-h1">Campaigns</h1>
          <p className="cm-sub">${sub}</p>
        </div>
        <div className="cm-head-acts">${MC.ui && MC.ui.LeadAgent ? h`<${MC.ui.LeadAgent} route="campaigns" label="your campaigns" />` : null}<${Btn} kind="primary" id="cmp-plan" icon="plus" onClick=${function () { setFocus({ mode: 'planner', id: null }); }}>Plan a campaign<//></div>
      </header>
      <${Tabs} id="cmp-modes" label="Campaign views" tabs=${MODES} value=${mode} panelId="cmp-mode-panel"
        onChange=${function (m) { lastIndexMode = m; setFocus({ mode: m, id: null }); }} />
      <div id="cmp-mode-panel" role="tabpanel" aria-labelledby=${'cmp-modes-' + mode}>${body}</div>
    </div>`;
  }

  function CampaignsView() {
    var ready = useSel(function (w) { return !!(w && w.campaigns); });
    var focus = useUiSel(function (s) { return s.focus && s.focus.campaigns; }) || EMPTY_OBJ;
    var mode = focus.mode || 'board';
    // A switch between the index, the planner and a campaign replaces the page content: move focus to the new h1
    // (changing the Board/List/Calendar tab keeps focus where it is).
    var viewKey = mode === 'planner' || mode === 'detail' ? mode + ':' + (focus.id || '') : 'index';
    var seenKey = R().useRef(viewKey);
    R().useEffect(function () {
      if (seenKey.current === viewKey) return;
      seenKey.current = viewKey;
      var el = document.getElementById('page-title');
      try { if (el) el.focus({ preventScroll: false }); } catch (e) { /* noop */ }
    }, [viewKey]);
    var body;
    if (!ready) {
      body = h`<div className="cm-index"><header className="cm-head"><div className="cm-head-titles">
        <h1 id="page-title" tabIndex="-1" className="cm-h1">Campaigns</h1><p className="cm-sub">Loading campaigns${ELL}</p></div></header></div>`;
    } else if (mode === 'detail' && focus.id) body = h`<${Detail} focus=${focus} backMode=${lastIndexMode} />`;
    else if (mode === 'planner') body = h`<${PlannerView} key=${'planner-' + (focus.id || 'new')} focus=${focus} />`;
    else {
      var m = mode === 'list' || mode === 'calendar' || mode === 'always' || mode === 'offers' || mode === 'rules' || mode === 'experiments' ? mode : 'board';
      lastIndexMode = m;
      body = h`<${Index} mode=${m} />`;
    }
    return h`<section className="v-campaigns">${body}</section>`;
  }

  MC.views.campaigns = CampaignsView;
})();
