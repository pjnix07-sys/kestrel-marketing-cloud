/* Marketing Cloud - what-if screens (Phase 4b, lane G; docs/GAPS-PLAN.md D4, D5, D6). Logic lives in js/core/whatif.js (MC.whatif).
   MC.ui.JourneyTest  {campaign, steps?, exitOnOrder?}  Walk one person through a journey or program, and the expected people at each step.
   MC.ui.WhatIf       {mode: 'goal', brief, onApply} | {mode: 'campaign', campaign} | {mode: 'spend', campaignId?}  Sliders that redraw the forecast range.
   MC.ui.OfferCalc    {}  What each discount depth gives away and adds.
   Agents check and propose; nothing here changes the world until you press Apply, and every Apply is a logged action with Undo. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.ui = MC.ui || {};
  var R = function () { return window.React; };
  function h() { return MC.html.apply(null, arguments); }
  function ui(n) { return MC.ui && MC.ui[n]; }
  function W() { return MC.whatif; }
  function world() { return MC.store.getState(); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function num(n) { return MC.fmt.num(Math.round(n)); }
  function money(n, c) { return MC.fmt.money(n, c ? { compact: true } : undefined); }
  function mk(n) { return money(n, true); }
  function signed(n) { return (n < 0 ? '−' : '+') + mk(Math.abs(n)); }
  function plural(n, a, b) { return num(n) + ' ' + (n === 1 ? a : b); }
  function Btn(p) { var B = ui('Button'); return h`<${B} ...${p}>${p.children}<//>`; }
  function useTick() { return MC.hooks.useSelect(function (w) { return w && w.meta ? w.meta.tick : 0; }); }
  var CH_NAME = { email: 'Email', sms: 'SMS', push: 'Push', social: 'Social', web: 'Web ads' };
  var OWNED = ['email', 'sms', 'push'];

  /* ---------------- a forecast range: one bar, the likely value, the goal ---------------- */
  function RangeBar(p) {
    var f = p.format || function (x) { return num(x); };
    var top = Math.max(p.hi || 0, p.target || 0, p.base ? p.base.hi : 0, 1) * 1.08;
    function pos(x) { return Math.max(0, Math.min(100, x / top * 100)) + '%'; }
    var label = p.label + ': likely ' + f(p.mid) + ', between ' + f(p.lo) + ' and ' + f(p.hi) + (p.target ? '; goal ' + f(p.target) : '') + (p.base && p.changed ? '; with your plan ' + f(p.base.lo) + ' to ' + f(p.base.hi) : '');
    return h`<div className="wi-bar" role="img" aria-label=${label}>
      <div className="wi-bar-track">
        ${p.base && p.changed ? h`<span className="wi-bar-base" style=${{ left: pos(p.base.lo), width: 'calc(' + pos(p.base.hi) + ' - ' + pos(p.base.lo) + ')' }} title=${'With your plan: ' + f(p.base.lo) + ' to ' + f(p.base.hi)}></span>` : null}
        <span className="wi-bar-band" style=${{ left: pos(p.lo), width: 'calc(' + pos(p.hi) + ' - ' + pos(p.lo) + ')' }} title=${'Most likely between ' + f(p.lo) + ' and ' + f(p.hi)}></span>
        <span className="wi-bar-mid" style=${{ left: pos(p.mid) }} title=${'Likely ' + f(p.mid)}></span>
        ${p.target ? h`<span className="wi-bar-goal" style=${{ left: pos(p.target) }} title=${'Goal ' + f(p.target)}><span className="wi-bar-goal-l">Goal ${f(p.target)}</span></span>` : null}
      </div>
      <div className="wi-bar-ends num"><span>${f(0)}</span><span>${f(top)}</span></div>
      <dl className="wi-bar-table">
        <div><dt>Low</dt><dd className="num">${f(p.lo)}</dd></div><div><dt>Likely</dt><dd className="num">${f(p.mid)}</dd></div><div><dt>High</dt><dd className="num">${f(p.hi)}</dd></div>
        ${p.target ? h`<div><dt>Goal</dt><dd className="num">${f(p.target)}</dd></div>` : null}
      </dl>
    </div>`;
  }
  MC.ui.RangeBar = RangeBar;

  function Field(p) {
    return h`<div className="wi-ctl"><div className="wi-ctl-head"><label className="k-label" htmlFor=${p.id}>${p.label}</label><output className="wi-ctl-val num" htmlFor=${p.id}>${p.text}</output></div>${p.children}${p.hint ? h`<p className="wi-hint">${p.hint}</p>` : null}</div>`;
  }
  function Slide(p) {
    var S = ui('Slider');
    return h`<${Field} id=${p.id} label=${p.label} text=${p.text} hint=${p.hint}><${S} id=${p.id} label=${p.label} min=${p.min} max=${p.max} step=${p.step} value=${p.value} hideValue=${true} onChange=${p.onChange} /><//>`;
  }
  function niceStep(span) { var s = span / 40, m = Math.pow(10, Math.floor(Math.log(s) / Math.LN10)); return Math.max(1, Math.round(s / m) * m); }
  function Channels(p) {
    var C = ui('ChipToggle');
    return h`<div className="wi-ctl"><div className="wi-ctl-head"><span className="k-label" id=${p.id + '-l'}>Channels</span></div>
      <div className="wi-chips" role="group" aria-labelledby=${p.id + '-l'}>${p.all.map(function (ch) {
        return h`<${C} key=${ch} size="sm" checked=${p.on.indexOf(ch) >= 0} label=${CH_NAME[ch] || ch} onChange=${function () { p.onPick(ch); }} />`;
      })}</div>${p.hint ? h`<p className="wi-hint">${p.hint}</p>` : null}</div>`;
  }
  function Headline(p) {
    var f = p.f, fmt = p.fmt, noun = p.noun;
    return h`<p className="wi-line"><strong className="num">${fmt(f.lo)} to ${fmt(f.hi)}</strong> ${noun}, likely about <span className="num">${fmt(f.mid)}</span>.${isNum(f.chance) && f.target ? h` About <strong className="num">${Math.round(f.chance * 100)}%</strong> chance of reaching ${fmt(f.target)}.` : null}</p>`;
  }

  /* ---------------- D5: the goal brief-back ---------------- */
  function fieldOf(brief, key) { return (brief.fields || []).filter(function (f) { return f.key === key; })[0] || null; }
  function GoalWhatIf(p) {
    var React = R(), L = MC.lead, b = p.brief, w = world();
    useTick();
    var os = React.useState({}), ov = os[0], setOv = os[1];
    var fT = fieldOf(b, 'target'), fD = fieldOf(b, 'deadline'), fB = fieldOf(b, 'budget'), fX = fieldOf(b, 'discount'), fC = fieldOf(b, 'channels');
    var today = MC.time.dayOf(w.meta.tick);
    var base = { metric: b.metric, template: b.template, target: fT && fT.value, byDay: fD && fD.value, budget: fB && fB.value, discountCap: fX ? fX.value : null, channels: (fC && fC.use) || [], segmentId: b.audienceId || null };
    var scn = Object.assign({}, base);
    ['target', 'byDay', 'budget', 'discountCap', 'channels'].forEach(function (k) { if (ov[k] !== undefined) scn[k] = ov[k]; });
    var f0 = React.useMemo(function () { return W().goalForecast(w, base); }, [JSON.stringify(base), Math.floor(w.meta.tick / 24)]);
    var f = React.useMemo(function () { return W().goalForecast(w, scn); }, [JSON.stringify(scn), Math.floor(w.meta.tick / 24)]);
    var changed = Object.keys(ov).some(function (k) { return JSON.stringify(ov[k]) !== JSON.stringify(base[k]); });
    function set(k, v) { var n = Object.assign({}, ov); n[k] = v; setOv(n); }
    var fmt = function (x) { return b.metric === 'revenue' ? mk(x) : num(x); };
    if (!f0.ok && !(isNum(base.byDay) && base.budget > 0)) return h`<p className="wi-note" id="wi-goal-reason">${f0.reason}</p>`;
    var noun = f.ok ? f.noun : '';
    var day = isNum(scn.byDay) ? scn.byDay : today + 14, dmax = Math.max(today + 45, day + 7);
    var tgt = isNum(scn.target) ? scn.target : (isNum(base.target) ? base.target : 0), tmax = Math.max(tgt * 3, 10), bud = isNum(scn.budget) ? scn.budget : 0;
    var chAll = MC.CH.ALL, enabled = fC ? fC.value : chAll;
    function apply() {
      var patch = {};
      if (ov.target !== undefined) patch.target = ov.target;
      if (ov.byDay !== undefined) patch.by = ov.byDay;
      if (ov.budget !== undefined) patch.maxSpend = ov.budget;
      if (ov.discountCap !== undefined) patch.maxDiscountPct = ov.discountCap;
      if (ov.channels !== undefined) patch.channels = ov.channels.concat(enabled.filter(function (c) { return ov.channels.indexOf(c) < 0 && (fC.use || []).indexOf(c) < 0; }));
      p.onApply(patch); setOv({});
    }
    return h`<div className="wi" id="wi-goal">
      ${f.ok ? h`<${Headline} f=${f} fmt=${fmt} noun=${noun} />` : h`<p className="wi-note" id="wi-goal-reason">${f.reason}</p>`}
      <${MC.ui.Details} id="wi-goal-try" summary="What if I change the numbers?">
        <div className="wi-body">
          ${f.ok ? h`<${RangeBar} lo=${f.lo} mid=${f.mid} hi=${f.hi} target=${f.target} base=${f0.ok ? { lo: f0.lo, hi: f0.hi } : null} changed=${changed} format=${fmt} label="Forecast" />` : null}
          <div className="wi-grid">
            ${isNum(base.target) ? h`<${Slide} id="wi-g-target" label="Target" min=${Math.max(1, Math.round(base.target / 4))} max=${tmax} step=${niceStep(tmax)} value=${tgt} text=${fmt(tgt)} onChange=${function (v) { set('target', v); }} />` : null}
            ${isNum(base.byDay) ? h`<${Slide} id="wi-g-day" label="Deadline" min=${today + 3} max=${dmax} step=${1} value=${day} text=${MC.fmt.dayShort(day) + ' (' + (day - today) + ' days)'} onChange=${function (v) { set('byDay', v); }} />` : null}
            ${base.budget > 0 ? h`<${Slide} id="wi-g-budget" label="Budget ceiling" min=${Math.max(100, Math.round(base.budget / 4 / 100) * 100)} max=${Math.round(base.budget * 3 / 100) * 100} step=${100} value=${bud} text=${money(bud)} onChange=${function (v) { set('budget', v); }} />` : null}
            ${fX ? h`<${Slide} id="wi-g-disc" label="Discount limit" min=${0} max=${30} step=${5} value=${isNum(scn.discountCap) ? scn.discountCap : 30} text=${isNum(scn.discountCap) ? (scn.discountCap ? 'Up to ' + scn.discountCap + '% off' : 'No discounts') : 'No limit'}
              hint="Planned offers stop at 25% off. Moving this down changes which offer the Planner uses." onChange=${function (v) { set('discountCap', v >= 30 ? null : v); }} />` : null}
          </div>
          ${fC ? h`<${Channels} id="wi-g-ch" all=${fC.use || []} on=${scn.channels || []}
            hint="The Planner may still leave out a channel that would not help." onPick=${function (c) { var cur = scn.channels || []; set('channels', cur.indexOf(c) >= 0 ? cur.filter(function (x) { return x !== c; }) : cur.concat([c])); }} />` : null}
          ${f.ok && f.notes && f.notes.length ? h`<ul className="wi-notes">${f.notes.map(function (t, i) { return h`<li key=${i}>${t}</li>`; })}</ul>` : null}
          <div className="wi-actions">
            <${Btn} kind="primary" size="sm" id="wi-g-apply" disabled=${!changed} onClick=${apply}>Use these numbers<//>
            <${Btn} kind="ghost" size="sm" id="wi-g-reset" disabled=${!Object.keys(ov).length} onClick=${function () { setOv({}); }}>Reset<//>
          </div>
          ${f.ok ? h`<${MC.ui.Details} id="wi-goal-how" summary="How this was worked out"><p className="wi-hint">${f.why} ${f.basis === 'plan' ? 'The range covers most outcomes (80%).' : ''}</p><//>` : null}
        </div>
      <//>
    </div>`;
  }

  /* ---------------- D5: the campaign brief ---------------- */
  var OFFER_TIERS = ['none', 'freeship', 'pct15', 'pct25', 'gift'];
  function runActions(actions) {
    var C = MC.catalog, inv = [], res = { ok: true };
    for (var i = 0; i < actions.length; i++) {
      var a = actions[i], before = C.inverse(world(), { type: a.type, payload: a.payload }), r = MC.store.dispatch({ type: a.type, payload: a.payload });
      if (!r || !r.ok) { res = { ok: false, error: (r && r.error) || 'That did not work.' }; break; }
      inv.unshift(before);
    }
    res.undo = inv.reduce(function (a, b) { return a.concat(b); }, []);
    return res;
  }
  function CampaignWhatIf(p) {
    var React = R(), c0 = p.campaign, w = world();
    useTick();
    var c = w.campaigns.byId[c0.id] || c0;
    var days0 = Math.max(1, Math.round((c.endTick - c.startTick) / 24));
    var base = { budget: c.budget.total, days: days0, offer: c.offer || 'none', channels: (c.channels || []).slice() };
    var os = React.useState({}), ov = os[0], setOv = os[1], ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    var scn = Object.assign({}, base, ov);
    var key = JSON.stringify([scn, c.ver, Math.floor(w.meta.tick / 24)]);
    var f0 = React.useMemo(function () { return W().campaignForecast(w, c, base); }, [JSON.stringify(base), c.ver, Math.floor(w.meta.tick / 24)]);
    var f = React.useMemo(function () { return W().campaignForecast(w, c, scn); }, [key]);
    var changed = Object.keys(ov).some(function (k) { return JSON.stringify(ov[k]) !== JSON.stringify(base[k]); });
    var editable = c.status === 'draft' || c.status === 'scheduled';
    function set(k, v) { var n = Object.assign({}, ov); n[k] = v; setOv(n); setMsg(null); }
    function apply() {
      var acts = [], patch = {};
      if (ov.budget !== undefined && ov.budget !== base.budget) {
        var by = {}, tot = 0; c.channels.forEach(function (ch) { tot += c.budget.byChannel[ch] || 0; });
        c.channels.forEach(function (ch) { by[ch] = Math.round(tot > 0 ? (c.budget.byChannel[ch] || 0) / tot * ov.budget : ov.budget / c.channels.length); });
        acts.push({ type: 'campaign/setBudget', payload: { id: c.id, byChannel: by } });
      }
      if (ov.days !== undefined && ov.days !== base.days) patch.endTick = c.startTick + ov.days * 24;
      if (ov.offer !== undefined && ov.offer !== base.offer) patch.offer = ov.offer;
      if (Object.keys(patch).length) acts.push({ type: 'campaign/update', payload: { id: c.id, patch: patch } });
      if (!acts.length) { setMsg({ tone: 'good', text: 'Only the channel switches changed, and those are not applied here. Change the channels in the campaign’s plan.' }); return; }
      var r = runActions(acts);
      if (!r.ok) { setMsg({ tone: 'crit', text: r.error }); return; }
      setOv({}); setMsg({ tone: 'good', text: 'Applied to ' + c.name + '.', undo: r.undo });
    }
    function undo() { if (msg && msg.undo) { msg.undo.forEach(function (a) { MC.store.dispatch({ type: a.type, payload: a.payload }); }); setMsg({ tone: 'good', text: 'Undone.' }); } }
    var fmt = mk;
    if (!f.ok && !f0.ok) return h`<p className="wi-note" id="wi-cmp-reason">${f0.reason}</p>`;
    var bmax = Math.round(base.budget * 3 / 100) * 100;
    return h`<div className="wi" id="wi-campaign">
      <${MC.ui.Details} id="wi-cmp-try" summary="What if I change the budget, dates or offer?">
        <div className="wi-body">
          ${f.ok ? h`<${Headline} f=${f} fmt=${fmt} noun="in revenue" />` : h`<p className="wi-note">${f.reason}</p>`}
          ${f.ok ? h`<${RangeBar} lo=${f.lo} mid=${f.mid} hi=${f.hi} target=${f.target} base=${f0.ok ? { lo: f0.lo, hi: f0.hi } : null} changed=${changed} format=${fmt} label="Revenue" />` : null}
          <div className="wi-grid">
            <${Slide} id="wi-c-budget" label="Budget" min=${Math.max(100, Math.round(base.budget / 4 / 100) * 100)} max=${Math.max(bmax, 500)} step=${100} value=${scn.budget} text=${money(scn.budget)} onChange=${function (v) { set('budget', v); }} />
            <${Slide} id="wi-c-days" label="Runs for" min=${1} max=${Math.max(30, base.days * 2)} step=${1} value=${scn.days} text=${plural(scn.days, 'day', 'days')} onChange=${function (v) { set('days', v); }} />
            <div className="wi-ctl"><div className="wi-ctl-head"><label className="k-label" htmlFor="wi-c-offer">Offer</label></div>
              <${ui('Select')} id="wi-c-offer" value=${scn.offer} options=${OFFER_TIERS.map(function (t) { return { value: t, label: W().TIER_LABEL[t] }; })} onChange=${function (v) { set('offer', v); }} /></div>
          </div>
          ${base.channels.length > 1 ? h`<${Channels} id="wi-c-ch" all=${base.channels} on=${scn.channels} hint="Switching a channel off shows what you would lose. It is not applied from here." onPick=${function (ch) { set('channels', scn.channels.indexOf(ch) >= 0 ? scn.channels.filter(function (x) { return x !== ch; }) : scn.channels.concat([ch])); }} />` : null}
          ${f.ok && f.notes.length ? h`<ul className="wi-notes">${f.notes.map(function (t, i) { return h`<li key=${i}>${t}</li>`; })}</ul>` : null}
          <div className="wi-actions">
            ${editable ? h`<${Btn} kind="primary" size="sm" id="wi-c-apply" disabled=${!changed} onClick=${apply}>Apply to this campaign<//>` : null}
            <${Btn} kind="ghost" size="sm" id="wi-c-reset" disabled=${!Object.keys(ov).length} onClick=${function () { setOv({}); setMsg(null); }}>Reset<//>
          </div>
          ${msg ? h`<p className=${cx('wi-msg', 'is-' + msg.tone)} role="status">${msg.text} ${msg.undo && msg.undo.length ? h`<button type="button" className="wi-link" id="wi-c-undo" onClick=${undo}>Undo</button>` : null}</p>` : null}
          ${f.ok ? h`<${MC.ui.Details} id="wi-cmp-how" summary="How this was worked out"><p className="wi-hint">${f.why} Channels count for the share of revenue they brought in past campaigns; an offer changes orders and the price each one pays, from your own campaigns with and without offers.</p><//>` : null}
        </div>
      <//>
    </div>`;
  }

  /* ---------------- D5: the live budget simulator (moved here from Results) ---------------- */
  function spendData(w, cid) {
    var c = w.campaigns.byId[cid];
    if (!c) return null;
    var F = MC.F, t = MC.time.dayOf(w.meta.tick), days = w.metrics.days, D0 = MC.time.DAY0 !== undefined ? MC.time.DAY0 : -60;
    var lastDay = MC.time.dayOf(c.endTick - 1);
    var left = (c.status === 'live' || c.status === 'paused') ? Math.max(0, lastDay - Math.max(t, MC.time.dayOf(c.startTick)) + 1) : 0;
    var channels = c.channels.map(function (ch) {
      var spent = 0, pts = [];
      for (var i = 0; i < days.length; i++) {
        var d = days[i].day != null ? days[i].day : D0 + i, cd = days[i].c && days[i].c[cid], fx = cd && cd.ch && cd.ch[ch];
        if (!fx || d >= t) continue;
        spent += fx[F.COST];
        if (d >= t - 21 && fx[F.COST] > 0) pts.push({ spend: fx[F.COST], revenue: fx[F.REV] });
      }
      var cur = null;
      try { cur = MC.sim.dailyBudget(w, cid, ch, t); } catch (e) { cur = null; }
      if (!isNum(cur)) cur = left > 0 ? Math.max(0, ((c.budget.byChannel || {})[ch] || 0) - spent) / left : 0;
      var curve = null;
      if (pts.length) { try { var k = MC.models.fitResponse(pts); if (k && k.A > 0 && k.B > 0) curve = k; } catch (e2) { curve = null; } }
      return { ch: ch, spent: spent, current: cur, curve: curve, budget: (c.budget.byChannel || {})[ch] || 0 };
    });
    return { c: c, left: left, channels: channels };
  }
  function bestSplit(data, plan) {
    var cs = data.channels.filter(function (x) { return x.curve; }), total = 0;
    cs.forEach(function (x) { total += plan[x.ch]; });
    if (!cs.length || !(total > 0)) return null;
    function spendAt(lam) { var s = 0, out = {}; cs.forEach(function (x) { var v = Math.max(0, x.curve.B * Math.log(x.curve.A / (x.curve.B * lam))); out[x.ch] = v; s += v; }); return { s: s, out: out }; }
    var lo = 1e-9, hi = 1e3;
    for (var i = 0; i < 80; i++) { var mid = Math.sqrt(lo * hi); if (spendAt(mid).s > total) lo = mid; else hi = mid; }
    return spendAt(Math.sqrt(lo * hi)).out;
  }
  function SpendBody(p) {
    var React = R(), data = p.data, c = data.c, M = MC.models;
    var ds = React.useState(null), draft = ds[0], setDraft = ds[1], cs = React.useState(false), confirming = cs[0], setConfirming = cs[1], ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    var plan = {}; data.channels.forEach(function (x) { plan[x.ch] = draft && isNum(draft[x.ch]) ? draft[x.ch] : x.current; });
    var L = data.left, nowRev = 0, newRev = 0, nowSp = 0, newSp = 0, v = 0, fitted = 0;
    data.channels.forEach(function (x) {
      if (!x.curve) return;
      fitted++; nowRev += M.response(x.curve, x.current) * L; newRev += M.response(x.curve, plan[x.ch]) * L; nowSp += x.current * L; newSp += plan[x.ch] * L; v += Math.pow(x.curve.sd || 0, 2) * L;
    });
    var sd = Math.sqrt(v), lo = Math.max(0, newRev - 1.2816 * sd), hi = newRev + 1.2816 * sd;
    var dirty = !!draft && data.channels.some(function (x) { return Math.abs(plan[x.ch] - x.current) > 0.005; });
    function setCh(ch, val) { setMsg(null); setConfirming(false); setDraft(Object.assign({}, plan, draft || {}, (function () { var o = {}; o[ch] = val; return o; })())); }
    function byChannel() { var o = Object.assign({}, c.budget.byChannel); data.channels.forEach(function (x) { o[x.ch] = Math.max(0, Math.round(x.spent + plan[x.ch] * L)); }); return o; }
    function applyIt() {
      var r = runActions([{ type: 'campaign/setBudget', payload: { id: c.id, byChannel: byChannel() } }]);
      setConfirming(false);
      if (r.ok) { setDraft(null); setMsg({ tone: 'good', text: 'Budget updated for ' + c.name + '. Budget Pacer works from the new totals at its next run.', undo: r.undo }); } else setMsg({ tone: 'crit', text: r.error });
    }
    function undo() { if (msg && msg.undo) { msg.undo.forEach(function (a) { MC.store.dispatch({ type: a.type, payload: a.payload }); }); setMsg({ tone: 'good', text: 'Undone.' }); } }
    function askPacer() { var r = MC.store.dispatch({ type: 'agent/runNow', payload: { id: 'pacer' } }); setMsg(r && r.ok ? { tone: 'good', text: 'Budget Pacer will review ' + c.name + ' shortly and post any proposal to Approvals.' } : { tone: 'crit', text: (r && r.error) || 'Could not queue Budget Pacer.' }); }
    if (L <= 0) return h`<p className="wi-note">This campaign has no days left to plan.</p>`;
    if (!fitted) return h`<p className="wi-note">Not enough spend history to fit response curves yet. A channel needs at least one full day of spend.</p>`;
    var RC = MC.charts && MC.charts.ResponseCurve;
    var dRoas = function (r, s) { return s > 0 ? (r / s).toFixed(1) + '×' : '–'; };
    var bc = byChannel();
    return h`<div className="wi-body" id="wi-spend">
      <p className="wi-line"><strong className="num">Predicted revenue ${mk(newRev)}</strong> (${mk(lo)} to ${mk(hi)}) against <span className="num">${mk(nowRev)}</span> now. Return <span className="num">${dRoas(nowRev, nowSp)} to ${dRoas(newRev, newSp)}</span> over the ${plural(L, 'day', 'days')} left.</p>
      <div className="wi-grid">${data.channels.map(function (x) {
        var max = Math.max(x.current * 3, x.curve ? x.curve.B * 3 : 0, 20), pw = Math.pow(10, Math.floor(Math.log(max) / Math.LN10)); max = Math.ceil(max / pw) * pw;
        var mg = x.curve ? M.marginal(x.curve, plan[x.ch]) : null;
        return h`<div key=${x.ch} className="wi-curve">
          <${Slide} id=${'wi-s-' + x.ch} label=${CH_NAME[x.ch] || x.ch} min=${0} max=${max} step=${max >= 2000 ? 10 : (max >= 200 ? 1 : 0.5)} value=${Math.min(plan[x.ch], max)} text=${money(plan[x.ch]) + ' a day'} onChange=${function (val) { setCh(x.ch, val); }} />
          <p className="wi-hint num">Now ${money(x.current)} a day. ${mg != null ? 'The next $1 returns $' + mg.toFixed(2) + '.' : 'No spend history on this channel yet.'}</p>
          ${x.curve && RC ? h`<${RC} curve=${x.curve} current=${x.current} proposed=${Math.abs(plan[x.ch] - x.current) > 0.005 ? plan[x.ch] : undefined} maxSpend=${max} height=${120} label=${(CH_NAME[x.ch] || x.ch) + ' response curve'} color=${'chart-' + ((MC.CH.IDX[x.ch] || 0) + 1)} />` : null}
        </div>`;
      })}</div>
      ${confirming ? h`<div className="wi-confirm" role="group" aria-label="Confirm budget change"><p>Set ${c.name} budgets to ${data.channels.map(function (x) { return (CH_NAME[x.ch] || x.ch) + ' ' + money(bc[x.ch]); }).join(', ')}? Agents work from the new totals at their next run.</p>
        <div className="wi-actions"><${Btn} kind="primary" size="sm" id="wi-s-confirm" onClick=${applyIt}>Apply budget<//><${Btn} kind="ghost" size="sm" onClick=${function () { setConfirming(false); }}>Keep editing<//></div></div>`
        : h`<div className="wi-actions">
          <${Btn} kind="primary" size="sm" id="wi-s-apply" disabled=${!dirty} onClick=${function () { setConfirming(true); }}>Apply to campaign…<//>
          <${Btn} kind="secondary" size="sm" id="wi-s-best" onClick=${function () { var o = bestSplit(data, plan); if (o) { setMsg(null); setConfirming(false); var n = Object.assign({}, plan); Object.keys(o).forEach(function (k) { n[k] = Math.round(o[k] * 100) / 100; }); setDraft(n); } }}>Best split for this spend<//>
          <${Btn} kind="ghost" size="sm" disabled=${!draft} onClick=${function () { setDraft(null); setMsg(null); }}>Reset<//>
          <${Btn} kind="secondary" size="sm" onClick=${askPacer}>Ask Budget Pacer to evaluate<//></div>`}
      ${msg ? h`<p className=${cx('wi-msg', 'is-' + msg.tone)} role="status">${msg.text} ${msg.undo && msg.undo.length ? h`<button type="button" className="wi-link" onClick=${undo}>Undo</button>` : null}</p>` : null}
      <p className="wi-hint">Predictions follow each channel’s fitted response curve; the range is the curve’s fit error (80%). Nothing changes until you apply it.</p>
    </div>`;
  }
  function SpendWhatIf(p) {
    var React = R();
    useTick();
    var w = world(), cands = (w.campaigns.order || []).filter(function (id) { var c = w.campaigns.byId[id]; return c && (c.status === 'live' || c.status === 'paused'); });
    var ls = React.useState(null), local = ls[0], setLocal = ls[1];
    var cid = local && cands.indexOf(local) >= 0 ? local : (p.campaignId && cands.indexOf(p.campaignId) >= 0 ? p.campaignId : cands[0] || null);
    var data = cid ? spendData(w, cid) : null;
    return h`<div className="wi" id="wi-spend-wrap">
      ${cands.length > 1 ? h`<div className="wi-pick"><label className="k-label" htmlFor="wi-s-campaign">Campaign</label>
        <${ui('Select')} id="wi-s-campaign" value=${cid || ''} options=${cands.map(function (id) { return { value: id, label: w.campaigns.byId[id].name }; })} onChange=${setLocal} /></div>` : null}
      ${!cid ? h`<p className="wi-note">Nothing is live right now. This works on live or paused campaigns with spend history.</p>` : (data ? h`<${SpendBody} key=${cid + ':' + (w.campaigns.byId[cid].ver || 0)} data=${data} />` : null)}
    </div>`;
  }

  MC.ui.WhatIf = function WhatIf(p) {
    if (!MC.whatif) return null;
    if (p.mode === 'goal') return h`<${GoalWhatIf} ...${p} />`;
    if (p.mode === 'spend') return h`<${SpendWhatIf} ...${p} />`;
    return h`<${CampaignWhatIf} ...${p} />`;
  };

  /* ---------------- D4: test a person ---------------- */
  function afterText(hours) {
    if (hours <= 0) return 'at the start';
    if (hours < 24) return hours + (hours === 1 ? ' hour' : ' hours') + ' in';
    var d = Math.floor(hours / 24), r = hours % 24;
    return 'day ' + (d + 1) + (r ? ', ' + r + 'h' : '');
  }
  function Walk(p) {
    var res = p.res, w = world(), React = R(), ps = React.useState({}), open = ps[0], setOpen = ps[1], PP = ui('PhonePreview');
    if (!res.ok) return h`<p className="wi-note">${res.reason}</p>`;
    var who = res.person.name || 'They';
    var last = res.rows[res.rows.length - 1], sent = res.rows.filter(function (r) { return r.type === 'send' && r.status !== 'skipped'; }).length;
    return h`<div className="wi-walk-wrap">
      <p className="wi-line" id="wi-walk-sum" role="status">${who} gets <strong className="num">${plural(sent, 'message', 'messages')}</strong> over <span className="num">${res.end.hours >= 24 ? plural(Math.round(res.end.hours / 24), 'day', 'days') : plural(res.end.hours, 'hour', 'hours')}</span>. ${res.end.text}</p>
      <ol className="wi-walk" aria-label="What happens, step by step">${res.rows.map(function (r) {
        var tone = r.status === 'skipped' ? 'is-skip' : (r.status === 'shifted' ? 'is-shift' : '');
        var v = r.message ? w.variants.byId[r.message.variantId] : null;
        return h`<li key=${r.n} className=${cx('wi-step', tone, 'is-' + r.type)}>
          <div className="wi-step-when"><span className="num">${r.when}</span><span className="wi-dim">${afterText(r.hours)}</span></div>
          <div className="wi-step-main">
            <p className="wi-step-title"><strong>${r.title || r.what}</strong>${r.branch ? h` <span className="wi-pill">${r.branch}</span>` : null}${r.status === 'skipped' ? h` <span className="wi-pill is-warn">Skipped</span>` : null}</p>
            ${r.title ? h`<p className="wi-step-what">${r.what}</p>` : null}
            ${r.why ? h`<p className="wi-dim">${r.why}</p>` : null}
            ${r.until ? h`<p className="wi-dim">Moves on ${r.until}.</p>` : null}
            ${r.shifts && r.shifts.length ? h`<ul className="wi-shifts">${r.shifts.map(function (t, i) { return h`<li key=${i}>${t}</li>`; })}</ul>` : null}
            ${r.splitPaths && res.person.source === 'made' ? h`<span className="wi-inline"><label className="k-label" htmlFor=${'wi-sp-' + r.splitId}>Path</label><${ui('Select')} id=${'wi-sp-' + r.splitId} size="sm" value=${r.splitPicked} options=${r.splitPaths.map(function (b) { return { value: b.id, label: b.label }; })} onChange=${function (v2) { p.onSplit(r.splitId, v2); }} /></span>` : null}
            ${v && PP ? h`<div className="wi-msg-wrap"><button type="button" className="wi-link" aria-expanded=${!!open[r.n]} onClick=${function () { var n = Object.assign({}, open); n[r.n] = !n[r.n]; setOpen(n); }}>${open[r.n] ? 'Hide the message' : 'See the message (' + (v.name || r.message.channel) + ')'}</button>
              ${open[r.n] ? h`<${PP} variant=${v} world=${w} person=${{ id: 'dry', label: who, name: res.person.name }} />` : null}</div>` : null}
          </div>
        </li>`;
      })}</ol>
      <p className="wi-hint">${res.assumptions.join(' ')} The walk uses the same rules as the live send: consent, rest days, weekly and daily limits, quiet hours and the send window. Budget is not checked.</p>
    </div>`;
  }
  function Projection(p) {
    var pr = p.pr, steps = p.steps;
    if (!pr.ok) return h`<p className="wi-note" id="wi-proj-reason">${pr.reason}</p>`;
    var max = 1;
    steps.forEach(function (s) { var r = pr.rows[s.id]; if (r && r.enter) max = Math.max(max, r.enter.hi); });
    return h`<div className="wi-proj" id="wi-proj">
      <p className="wi-line">${pr.program ? 'About ' + num(pr.perWeek) + ' people a week would enter (from the last 30 days).' : plural(pr.people, 'person', 'people') + ' in the audience, ' + plural(pr.treated, 'person', 'people') + ' after the ' + pr.holdoutPct + '% held out to measure results.'}</p>
      <ul className="wi-proj-list">${steps.filter(function (s) { return s.type !== 'entry'; }).map(function (s) {
        var r = pr.rows[s.id]; if (!r) return null;
        return h`<li key=${s.id} className="wi-proj-row"><span className="wi-proj-name">${MC.journey.title(s)}</span>
          <span className="wi-proj-bar" aria-hidden="true"><i style=${{ width: r.enter ? Math.max(2, r.enter.mid / max * 100) + '%' : '0%' }}></i></span>
          <span className="wi-proj-n num">${r.text}</span>
          ${r.skipText ? h`<span className="wi-dim wi-proj-skip">${r.skipText}</span>` : null}</li>`;
      })}</ul>
      ${pr.notes.length ? h`<ul className="wi-notes">${pr.notes.map(function (t, i) { return h`<li key=${i}>${t}</li>`; })}</ul>` : null}
      <p className="wi-hint">Counts use how this audience can be messaged and what past sends did in your own workspace (opens, clicks, orders). The range is how little or much history there is.</p>
    </div>`;
  }
  function JourneyTest(p) {
    var React = R(), c = p.campaign, w = world();
    var tick = useTick(), hour = Math.floor(tick / 24);
    var steps = p.steps || (c.journey && c.journey.steps) || [];
    var people = React.useMemo(function () { return W().pickPeople(w, c, 12); }, [c.id, c.ver, hour]);
    var s1 = React.useState(people.length ? 'p' + people[0].idx : 'made'), who = s1[0], setWho = s1[1];
    var s2 = React.useState(W().DEFAULT_BEHAVIOUR), beh = s2[0], setBeh = s2[1];
    var s3 = React.useState({}), made = s3[0], setMade = s3[1];
    var s4 = React.useState({}), splits = s4[0], setSplits = s4[1];
    var person = who === 'made' ? W().madeUp(made) : W().personFrom(w, +who.slice(1));
    var res = React.useMemo(function () { return W().dryRun(w, c, person, { steps: steps, exitOnOrder: p.exitOnOrder, behaviour: beh, splits: splits }); },
      [c, steps, who, beh, JSON.stringify(made), JSON.stringify(splits), p.exitOnOrder, hour]);
    var pr = React.useMemo(function () { return W().project(w, c, { steps: steps, exitOnOrder: p.exitOnOrder }); }, [c, steps, p.exitOnOrder, hour]);
    var Sel = ui('Select'), TI = ui('TextInput'), Chip = ui('ChipToggle');
    function setM(k, v) { var n = Object.assign({}, made); n[k] = v; setMade(n); }
    var can = Object.assign({ email: true, sms: true, push: true }, made.can || {});
    return h`<div className="wi" id=${p.id || 'wi-test'}>
      <div className="wi-ctls">
        <div className="wi-ctl"><div className="wi-ctl-head"><label className="k-label" htmlFor="wi-who">Test with</label></div>
          <${Sel} id="wi-who" value=${who} options=${people.map(function (x) { return { value: 'p' + x.idx, label: x.label + ' (' + x.hint + ')' }; }).concat([{ value: 'made', label: 'Someone I make up' }])} onChange=${function (v) { setWho(v); setSplits({}); }} /></div>
        <div className="wi-ctl"><div className="wi-ctl-head"><label className="k-label" htmlFor="wi-beh">What they do</label></div>
          <${Sel} id="wi-beh" value=${beh} options=${W().BEHAVIOURS.map(function (b) { return { value: b.id, label: b.label }; })} onChange=${setBeh} /></div>
      </div>
      ${who === 'made' ? h`<div className="wi-ctls wi-made" id="wi-made">
        <div className="wi-ctl"><div className="wi-ctl-head"><label className="k-label" htmlFor="wi-m-name">First name</label></div><${TI} id="wi-m-name" value=${made.name === undefined ? 'Alex' : made.name} onChange=${function (v) { setM('name', v); }} /></div>
        <div className="wi-ctl"><span className="k-label" id="wi-m-can-l">Agreed to be messaged by</span><div className="wi-chips" role="group" aria-labelledby="wi-m-can-l">${OWNED.map(function (ch) {
          return h`<${Chip} key=${ch} size="sm" checked=${can[ch]} label=${CH_NAME[ch]} onChange=${function () { var n = Object.assign({}, can); n[ch] = !n[ch]; setM('can', n); }} />`; })}</div></div>
        <div className="wi-ctl"><div className="wi-ctl-head"><label className="k-label" htmlFor="wi-m-best">Best channel</label></div><${Sel} id="wi-m-best" value=${made.bestCh || 'email'} options=${OWNED.map(function (ch) { return { value: ch, label: CH_NAME[ch] }; })} onChange=${function (v) { setM('bestCh', v); }} /></div>
        <div className="wi-ctl"><div className="wi-ctl-head"><label className="k-label" htmlFor="wi-m-prop">Likely to buy</label></div><${Sel} id="wi-m-prop" value=${String(isNum(made.prop) ? made.prop : 0.4)} options=${[{ value: '0.1', label: 'Unlikely (10%)' }, { value: '0.4', label: 'Maybe (40%)' }, { value: '0.8', label: 'Very likely (80%)' }]} onChange=${function (v) { setM('prop', +v); }} /></div>
        <div className="wi-ctl"><div className="wi-ctl-head"><label className="k-label" htmlFor="wi-m-tz">Where they are</label></div><${Sel} id="wi-m-tz" value=${String(isNum(made.tz) ? made.tz : 0)} options=${W().TZ_CHOICES.map(function (x) { return { value: String(x.value), label: x.label }; })} onChange=${function (v) { setM('tz', +v); }} /></div>
      </div>` : null}
      <${Walk} res=${res} onSplit=${function (id, v) { var n = Object.assign({}, splits); n[id] = v; setSplits(n); }} />
      <h3 className="wi-h3">How many people reach each step</h3>
      <${Projection} pr=${pr} steps=${steps} />
    </div>`;
  }
  MC.ui.JourneyTest = function (p) { return MC.whatif && p.campaign ? h`<${JourneyTest} ...${p} />` : null; };

  /* ---------------- D6: the offer calculator ---------------- */
  function OfferCalcBody(p) {
    var React = R(), w = world();
    var tick = useTick();
    var cands = (w.campaigns.order || []).filter(function (id) { var c = w.campaigns.byId[id]; return c && !c.program; });
    var firstOpen = cands.filter(function (id) { var s = w.campaigns.byId[id].status; return s === 'draft' || s === 'scheduled'; })[0] || cands[0] || null;
    var cs = React.useState(null), cid = cs[0] || firstOpen, setCid = cs[1];
    var ds = React.useState(15), depth = ds[0], setDepth = ds[1];
    var oc = React.useMemo(function () { return cid ? W().offerCurve(w, cid) : { ok: false, reason: 'There is no campaign to learn from yet.', rows: [] }; }, [cid, Math.floor(tick / 24)]);
    var LC = MC.charts && MC.charts.LineChart;
    if (!oc.ok) return h`<p className="wi-note" id="wi-oc-reason">${oc.reason}</p>`;
    var rows = oc.rows, c = oc.campaign, floorD = oc.floorDepth, N = oc.noun;
    var sel = rows.filter(function (r) { return r.depth === Math.min(depth, oc.maxDepth); })[0] || rows[0];
    var best = oc.best;
    var fmtM = function (v) { return mk(v); };
    var sentence = best && best.net.mid > 0 ? 'On ' + c.name + ' the best net margin is at ' + best.depth + '% off: about ' + signed(best.net.mid) + ' after giving away ' + mk(best.given) + '.'
      : best ? 'None of these pay for themselves in margin on ' + c.name + '. ' + best.depth + '% off comes closest at ' + signed(best.net.mid) + '.' : 'Every depth above zero is under your margin floor.';
    var series = [{ id: 'net', label: 'Net margin', color: 'chart-1', points: rows.map(function (r) { return { x: r.depth, y: r.net.mid }; }) }];
    var band = { points: rows.map(function (r) { return { x: r.depth, lo: r.net.lo, hi: r.net.hi }; }) };
    var markers = floorD > 0 && floorD <= oc.maxDepth ? [{ kind: 'event', x: floorD, label: 'Floor reached at ' + floorD + '% off' }] : [];
    var edit = ui('Select');
    return h`<div className="wi" id="wi-oc">
      <p className="wi-line" id="wi-oc-sentence" role="status">${sentence}</p>
      <div className="wi-ctls">
        <div className="wi-ctl"><div className="wi-ctl-head"><label className="k-label" htmlFor="wi-oc-camp">Campaign</label></div>
          <${edit} id="wi-oc-camp" value=${cid} options=${cands.map(function (id) { return { value: id, label: w.campaigns.byId[id].name + ' (' + w.campaigns.byId[id].status + ')' }; })} onChange=${setCid} /></div>
        <${Slide} id="wi-oc-depth" label="Try a discount" min=${0} max=${oc.maxDepth} step=${5} value=${Math.min(depth, oc.maxDepth)} text=${sel.depth + '% off'} onChange=${setDepth} />
      </div>
      <p className="wi-line" id="wi-oc-try"><strong className="num">${sel.depth}% off</strong>: ${sel.depth === 0 ? 'about ' + num(sel.orders.mid) + ' orders with no offer.' : h`about <span className="num">${num(sel.extra.lo)} to ${num(sel.extra.hi)}</span> ${N}, <span className="num">${mk(sel.given)}</span> of margin given away, <strong className=${cx('num', sel.net.mid < 0 && 'wi-neg')}>${signed(sel.net.mid)}</strong> net${sel.floorOk ? '' : '. Margin after the offer would be ' + sel.marginAfter + '%, under your ' + oc.floorPct + '% floor.'}`}</p>
      ${LC ? h`<div className="wi-chart"><${LC} series=${series} band=${band} bandLabel="Likely range (80%)" markers=${markers} xFormat=${function (x) { return x + '%'; }} yFormat=${fmtM} xLabel="Discount" height=${200} ariaLabel=${'Net margin by discount depth for ' + c.name + '. ' + sentence} /></div>` : null}
      <div className="wi-table-wrap"><table className="wi-table" aria-label="What each discount depth does">
        <thead><tr><th scope="col">Discount</th><th scope="col" className="num">${N.charAt(0).toUpperCase() + N.slice(1)}</th><th scope="col" className="num">Margin given away</th><th scope="col" className="num">Net margin</th><th scope="col" className="num">Margin after</th></tr></thead>
        <tbody>${rows.map(function (r) {
          return h`<tr key=${r.depth} className=${cx(best && r.depth === best.depth && 'is-best', r.depth === sel.depth && 'is-sel', !r.floorOk && 'is-under')}>
            <th scope="row">${r.depth === 0 ? 'No offer' : r.depth + '% off'}${!r.measured ? h`<span className="wi-dim">${' (estimated)'}</span>` : null}</th>
            <td className="num">${r.depth === 0 ? '–' : num(r.extra.lo) + ' to ' + num(r.extra.hi)}</td>
            <td className="num">${r.depth === 0 ? '–' : mk(r.given)}</td>
            <td className="num">${r.depth === 0 ? '–' : signed(r.net.mid) + ' (' + signed(r.net.lo) + ' to ' + signed(r.net.hi) + ')'}</td>
            <td className="num">${r.marginAfter}%${r.floorOk ? '' : ' under floor'}</td></tr>`;
        }).concat(oc.others.map(function (o) {
          return h`<tr key=${o.key}><th scope="row">${o.label}</th><td className="num">${num(o.extra.lo)} to ${num(o.extra.hi)}</td><td className="num">${mk(o.given)}</td><td className="num">${signed(o.net.mid)} (${signed(o.net.lo)} to ${signed(o.net.hi)})</td><td className="num">${o.marginAfter == null ? '–' : o.marginAfter + '%'}${o.floorOk ? '' : ' under floor'}</td></tr>`;
        }))}</tbody></table></div>
      <p className="wi-hint">${oc.basis === 'model' ? 'Based on how this store responds to offers and on what past campaigns converted.' : 'Based only on your own past campaigns with and without an offer, so it stops at the deepest discount you have run.'} Typical order ${money(oc.price)} at a ${oc.margin}% margin${oc.assumed ? ' (assumed; set your real margin under Margin guardrail and costs)' : ''}; your floor is ${oc.floorPct}%${floorD > 0 ? ', which a percent offer reaches at about ' + floorD + '% off' : ''}. ${plural(oc.audience, 'person', 'people')} in ${c.name}. Ranges cover most outcomes (80%).</p>
    </div>`;
  }
  MC.ui.OfferCalc = function OfferCalc() { return MC.whatif && MC.offers ? h`<${OfferCalcBody} />` : null; };
})();
