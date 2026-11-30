/* Marketing Cloud - Plan (#plan): MC.views.plan. The quarter in one place: each goal with its target, its budget envelope and what its
   campaigns hold; one suggestion from the Planner on where money should move (a decision card with ranges); an editable calendar
   (drag or use the arrow keys to move a campaign, add holds, blackouts and key dates, conflicts shown before you drop); and, in
   Details, spend against plan by month and credited against incremental revenue per goal. Reads MC.plan (js/core/plan.js). Every change
   is a logged action (plan/setEnvelope, plan/setQuarter, plan/addHold, plan/removeHold, campaign/setDates, campaign/setBudget) so
   it can be undone. Works the same on the sample and on a real workspace. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};

  var EMPTY = [];
  function R() { return window.React; }
  function h() { return MC.html.apply(null, arguments); }
  function ui(n) { return MC.ui && MC.ui[n]; }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function money(n, compact) { return MC.fmt.money(n, compact && Math.abs(n) >= 1000 ? { compact: true } : undefined); }
  function T() { return MC.time; }
  function Btn(p) { var B = ui('Button'); return h`<${B} ...${p}>${p.children}<//>`; }
  function world() { return MC.store.getState(); }
  function dispatch(type, payload) { try { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } }
  function toast(text, tone, actions) { try { MC.uiStore.addToast({ text: text, tone: tone || 'neutral', actions: actions || [] }); } catch (e) { /* no ui */ } }
  function dlabel(d) { return T().dayLabel(d, { style: 'short' }); }
  function range(a, b) { return dlabel(a) + (b !== a ? ' to ' + dlabel(b) : ''); }
  function usePlan() {
    var sig = MC.hooks.useSelect(function (w) {
      return w && w.meta ? [w.meta.tick, (w.log || EMPTY).length, w.plan ? w.plan.ver : 0, w.campaigns, w.missions].map(function (x) { return x && typeof x === 'object' ? (x.order ? x.order.length + ':' + (x.ver || '') : '') : x; }).join('|') + '|' + (w.rev ? w.rev.metrics : '') : '';
    });
    var cs = MC.hooks.useSelect(function (w) { return w && w.campaigns; }), pl = MC.hooks.useSelect(function (w) { return w && w.plan; });
    return R().useMemo(function () {
      var w = world(), P = MC.plan, rows = P.rows(w), pool = P.pool(w, rows);
      return { w: w, rows: rows, pool: pool, q: P.quarter(w), proposal: P.proposal(w), today: T().dayOf(w.meta.tick), st: P.state(w), sig: sig };
    }, [sig, cs, pl]);
  }

  /* ---------------- the Planner's suggestion ---------------- */
  var dismissed = {};
  function Suggestion(p) {
    var pr = p.proposal, ds = R().useState(null), done = ds[0], setDone = ds[1];
    var es = R().useState(null), err = es[0], setErr = es[1];
    var hs = R().useState(0), bump = hs[1];
    if (done) {
      return h`<section className="pl-card pl-card--done" aria-labelledby="pl-sug-h" role="status">
        <h2 className="pl-h2" id="pl-sug-h">${done.undone ? 'Put back' : 'Done: ' + done.headline}</h2>
        <p className="pl-muted">${done.undone ? 'The budgets are as they were.' : 'The envelopes and campaign budgets are updated and logged.'}</p>
        ${done.undone ? null : h`<div className="pl-actions"><${Btn} kind="secondary" size="sm" id="pl-undo" onClick=${function () {
          var bad = null;
          MC.store.batch(function () { done.undo.forEach(function (a) { var r = dispatch(a.type, a.payload); if (!r.ok && !bad) bad = r.error; }); });
          if (bad) setErr(bad); else setDone({ undone: true, headline: done.headline });
        }}>Undo<//></div>`}
        ${err ? h`<p className="pl-msg is-crit" role="alert">${err}</p>` : null}
      </section>`;
    }
    if (!pr || dismissed[pr.id]) return null;
    function approve() {
      var w = world(), undo = [];
      pr.actions.forEach(function (a) { MC.catalog.inverse(w, a, { origin: 'user' }).forEach(function (x) { undo.unshift(x); }); });
      var bad = null;
      MC.store.batch(function () {
        pr.actions.forEach(function (a) { if (bad) return; var r = dispatch(a.type, a.payload); if (!r.ok) bad = r.error; });
        if (bad) undo.forEach(function (a) { dispatch(a.type, a.payload); });
      });
      if (bad) { setErr(bad); return; }
      setErr(null); setDone({ headline: pr.headline, undo: undo });
    }
    var to = pr.to;
    return h`<section className="pl-card pl-suggest" aria-labelledby="pl-sug-h" id="pl-suggestion">
      <p className="pl-eyebrow">Suggested by Planner</p>
      <h2 className="pl-h2" id="pl-sug-h">${pr.headline}</h2>
      <p className="pl-sentence">${pr.why}</p>
      <dl className="pl-nums">
        <div><dt>You get</dt><dd className="num">${pr.gainText}</dd></div>
        <div><dt>It costs</dt><dd>${pr.moves.map(function (m) { return m.from === 'pool' ? 'Nothing that is planned: the money is unassigned.' : m.label + ': ' + (to && m.loss ? 'about ' + (m.loss.row.isMoney ? money(m.loss.lo, true) + ' to ' + money(m.loss.hi, true) : Math.round(m.loss.lo) + ' to ' + Math.round(m.loss.hi)) + ' ' + m.loss.row.unit + ' less, still heading for ' + Math.round((m.loss.row.fc.value - m.loss.mid) / m.loss.row.target * 100) + '% of its target.' : ''); }).join(' ')}</dd></div>
        <div><dt>Can I undo it</dt><dd>Yes. Undo puts every budget back.</dd></div>
      </dl>
      ${err ? h`<p className="pl-msg is-crit" role="alert">${err}</p>` : null}
      <div className="pl-actions">
        <${Btn} kind="primary" id="pl-approve" onClick=${approve}>Approve the move<//>
        <${Btn} kind="ghost" id="pl-dismiss" onClick=${function () { dismissed[pr.id] = true; bump(function (x) { return x + 1; }); setDone(null); setErr(null); p.onChange && p.onChange(); }}>Not now<//>
      </div>
      <${ui('Details')} id="pl-sug-how" summary="How this was worked out">
        <ul className="pl-list">
          <li>Results grow more slowly than spend (a dollar added returns about three quarters of the average dollar). So ${to.short} gains ${MC.plan.fmtValue(to, pr.gain.lo)} to ${MC.plan.fmtValue(to, pr.gain.hi)} ${to.unit}, using what its campaigns returned so far (${MC.plan.fmtValue(to, to.value)} for ${money(to.spent)}).</li>
          <li>Money is only taken from goals that stay on target even at the low end of their range, and only from budget that is not spent yet.</li>
          <li>The campaign budgets change by the same amount as the envelopes: ${pr.actions.filter(function (a) { return a.type === 'campaign/setBudget'; }).length} budget change${pr.actions.length > 2 ? 's' : ''} and ${pr.actions.filter(function (a) { return a.type === 'plan/setEnvelope'; }).length} envelope change${pr.actions.filter(function (a) { return a.type === 'plan/setEnvelope'; }).length === 1 ? '' : 's'}.</li>
          <li>The range is wide on purpose: ${money(pr.total)} more over ${pr.days} days is a guess from past returns, not a promise.</li>
        </ul>
      <//>
    </section>`;
  }

  /* ---------------- goals ---------------- */
  function EnvelopeEditor(p) {
    var row = p.row, vs = R().useState(row.envelope), v = vs[0], setV = vs[1], es = R().useState(null), err = es[0], setErr = es[1];
    var NI = ui('NumberInput'), Field = ui('Field');
    function save(val) { var r = dispatch('plan/setEnvelope', { id: row.id, amount: val }); if (!r.ok) setErr(r.error); else p.onDone(); }
    return h`<div className="pl-edit">
      <${Field} id=${'pl-env-' + row.id} label=${'Budget for ' + row.short} hint=${'Its campaigns hold ' + money(row.committed) + '.'}>
        <${NI} id=${'pl-env-' + row.id} value=${v} min=${0} step=${100} prefix="$" onChange=${function (x) { setV(x); setErr(null); }} />
      <//>
      ${err ? h`<p className="pl-msg is-crit" role="alert">${err}</p>` : null}
      <div className="pl-actions">
        <${Btn} kind="primary" size="sm" onClick=${function () { save(Math.round(+v || 0)); }}>Save budget<//>
        ${row.envelopeSet ? h`<${Btn} kind="secondary" size="sm" onClick=${function () { save(null); }}>Follow its campaigns<//>` : null}
        <${Btn} kind="ghost" size="sm" onClick=${p.onDone}>Cancel<//>
      </div>
    </div>`;
  }
  function Coverage(p) {
    var w = world(), cv = MC.plan.coverage(w, p.row);
    return h`<div className="pl-cover">
      ${cv.items.length ? h`<ul className="pl-list">${cv.items.map(function (c) { return h`<li key=${c.id}><button type="button" className="pl-link" onClick=${function () { MC.uiStore.setFocus('campaigns', { mode: 'detail', id: c.id, tab: 'overview' }); MC.nav.go('campaigns'); }}>${c.name}</button> <span className="pl-muted">${c.status}, ${c.range}</span></li>`; })}</ul>` : h`<p className="pl-muted">No campaign covers this goal yet.</p>`}
      ${cv.gaps.length ? h`<p className="pl-warnline">Nothing planned for ${cv.gaps.map(function (g) { return range(g.from, g.to); }).join(', ')}.</p>` : (p.row.state === 'done' ? null : h`<p className="pl-muted">Every day up to the deadline is covered.</p>`)}
      ${cv.events.length ? h`<p className="pl-muted">Key dates inside it: ${cv.events.map(function (e) { return e.label + ' (' + dlabel(e.day) + ', ' + (e.covered ? 'covered' : 'not covered') + ')'; }).join('; ')}.</p>` : null}
    </div>`;
  }
  function GoalRow(p) {
    var r = p.row, es = R().useState(false), editing = es[0], setEditing = es[1];
    var Meter = ui('Meter'), Details = ui('Details');
    var pctNow = r.target > 0 ? r.value / r.target : 0;
    var tone = { ahead: 'good', on: 'good', met: 'good', behind: 'warn', missed: 'crit' }[r.band] || 'accent';
    var lead = r.kind === 'goal' ? r.title : r.title;
    var line = r.text || (r.state === 'upcoming' ? 'Starts ' + dlabel(r.startDay) + '.' : r.band === 'early' ? 'Not enough results yet.' : (r.state === 'done' ? 'Ended: ' + P_fmt(r, r.value) + ' of ' + P_fmt(r, r.target) + (r.band === 'met' ? ', goal met.' : ', ' + P_fmt(r, Math.max(0, r.target - r.value)) + ' short.')
      : (r.band === 'behind' ? 'Behind pace: heading for ' : r.band === 'ahead' ? 'Ahead of pace: heading for ' : 'On pace for ') + P_fmt(r, r.fc.value) + ' of ' + P_fmt(r, r.target) + ' (' + P_fmt(r, r.fc.lo) + ' to ' + P_fmt(r, r.fc.hi) + ').'));
    return h`<li className=${cx('pl-goal', 'is-' + r.state)} id=${'pl-goal-' + r.id}>
      <div className="pl-goal-head">
        <h3 className="pl-h3">${r.kind === 'goal' ? h`<button type="button" className="pl-link pl-link--title" onClick=${function () { MC.nav.go('missions', r.id); }}>${lead}</button>` : lead}</h3>
        <span className=${cx('pl-pill', 'is-' + tone)}>${r.verdict}</span>
      </div>
      <p className="pl-goal-line num">${P_fmt(r, r.value)} of ${P_fmt(r, r.target)} ${r.unit}${r.by != null ? ', by ' + dlabel(r.by) : ''}</p>
      <${Meter} value=${r.value} max=${r.target} ghost=${r.fc.value} tone=${tone} label=${lead + ': ' + Math.round(pctNow * 100) + '% of target'} />
      <p className="pl-muted">${line}</p>
      <p className="pl-need" id=${'pl-need-' + r.id}>${MC.plan.needText(r)}</p>
      <p className="pl-muted">Budget <strong className="num">${money(r.envelope)}</strong>${r.envelopeSet ? '' : ' (what its campaigns hold)'} · spent <span className="num">${money(r.spent)}</span>
        ${r.state !== 'done' && !editing ? h` · <button type="button" className="pl-link" id=${'pl-edit-' + r.id} onClick=${function () { setEditing(true); }}>Edit budget</button>` : null}</p>
      ${editing ? h`<${EnvelopeEditor} row=${r} onDone=${function () { setEditing(false); }} />` : null}
      <${Details} id=${'pl-cov-' + r.id} summary="What covers this goal" open=${false}><${Coverage} row=${r} /><//>
    </li>`;
  }
  function P_fmt(r, x) { return MC.plan.fmtValue(r, x); }

  function QuarterBudget(p) {
    var pool = p.pool, es = R().useState(false), editing = es[0], setEditing = es[1], vs = R().useState(pool.total || 0), v = vs[0], setV = vs[1];
    var NI = ui('NumberInput'), Field = ui('Field'), Meter = ui('Meter');
    if (pool.total === null) {
      return h`<div className="pl-pool"><p className="pl-sentence">${money(pool.allocated, true)} is assigned to goals this quarter. Set a quarter budget to see what is left.</p>
        ${editing ? null : h`<${Btn} kind="secondary" size="sm" id="pl-set-quarter" onClick=${function () { setEditing(true); }}>Set the quarter budget<//>`}
        ${editing ? QForm() : null}</div>`;
    }
    function QForm() {
      return h`<div className="pl-edit"><${Field} id="pl-quarter-in" label="Quarter budget"><${NI} id="pl-quarter-in" value=${v} min=${0} step=${1000} prefix="$" onChange=${setV} /><//>
        <div className="pl-actions"><${Btn} kind="primary" size="sm" onClick=${function () { var r = dispatch('plan/setQuarter', { budget: Math.round(+v || 0) }); if (r.ok) setEditing(false); }}>Save<//>
        <${Btn} kind="ghost" size="sm" onClick=${function () { setEditing(false); }}>Cancel<//></div></div>`;
    }
    var over = pool.free < 0;
    return h`<div className="pl-pool">
      <p className="pl-sentence">${over ? 'Goals hold ' + money(-pool.free, true) + ' more than the quarter budget of ' + money(pool.total, true) + '.' : money(pool.free, true) + ' of ' + money(pool.total, true) + ' is not assigned to any goal.'}</p>
      <${Meter} value=${Math.min(pool.allocated, pool.total)} max=${Math.max(1, pool.total)} tone=${over ? 'warn' : 'accent'} label=${'Assigned ' + money(pool.allocated, true) + ' of ' + money(pool.total, true)} />
      <p className="pl-muted">${pool.assumed ? 'This quarter budget is assumed from the campaigns planned (15% above them). ' : ''}${editing ? '' : h`<button type="button" className="pl-link" id="pl-set-quarter" onClick=${function () { setV(pool.total); setEditing(true); }}>${pool.assumed ? 'Set your own' : 'Edit'}</button>`}${/* Phase 4b lane G (D5): the budget what-if lives in Results */ ' '}<button type="button" className="pl-link" id="pl-whatif" onClick=${function () { MC.uiStore.setFocus('analytics', { section: 'whatif' }); MC.nav.go('analytics'); }}>What if a campaign's budget moved?</button></p>
      ${editing ? QForm() : null}
    </div>`;
  }

  /* ---------------- calendar ---------------- */
  var SPAN = 42;
  function lanes(items, colOf, widthDays) {
    var ends = [], out = [];
    items.forEach(function (it) {
      var s = it.day, k = 0;
      while (ends[k] !== undefined && ends[k] >= s) k++;
      ends[k] = s + widthDays(it);
      out.push({ it: it, lane: k });
    });
    return out;
  }
  function Calendar(p) {
    var d = p.d, w = d.w, today = d.today, P = MC.plan;
    var fs = R().useState(today - 7), from = fs[0], setFrom = fs[1];
    var ps = R().useState(null), pend = ps[0], setPend = ps[1];          // { id, delta, mode: 'drag' | 'key' }
    var ms = R().useState(null), msg = ms[0], setMsg = ms[1];
    var gridRef = R().useRef(null), dragRef = R().useRef(null);
    var to = from + SPAN - 1, cal = P.calendarItems(w), keys = P.keyDates(w, from, to), holds = P.holds(w);
    var items = cal.items.filter(function (i) { return i.endDay >= from && i.startDay <= to; });
    var days = []; for (var i = 0; i < SPAN; i++) days.push(from + i);
    function col(day) { return Math.min(SPAN, Math.max(0, day - from)) + 2; }
    var klanes = lanes(keys.map(function (k) { return { day: k.day, k: k }; }), null, function (it) { return Math.ceil((it.k.label.length * 6.4 + 16) / 28); });
    var nK = klanes.reduce(function (m, x) { return Math.max(m, x.lane + 1); }, 1);
    var hlanes = lanes(holds.filter(function (x) { return x.toDay >= from && x.fromDay <= to; }).map(function (x) { return { day: x.fromDay, x: x }; }), null, function (it) { return Math.max(it.x.toDay - it.x.fromDay + 1, Math.ceil((it.x.label.length * 6.4 + 16) / 28)); });
    var nH = Math.max(1, hlanes.reduce(function (m, x) { return Math.max(m, x.lane + 1); }, 0));
    var r0 = 3, rK = r0, rH = rK + nK, rI = rH + nH;
    var cur = null;
    if (pend) {
      var it = cal.items.filter(function (x) { return x.id === pend.id; })[0];
      if (it) {
        var st = it.startTick + pend.delta * 24, en = it.endTick + pend.delta * 24;
        cur = { it: it, startTick: st, endTick: en, conflicts: P.conflicts(w, it.id, st, en) };
      }
    }
    var blocked = !!(cur && cur.conflicts.some(function (c) { return c.severity === 'block'; }));
    function commit(c) {
      if (!c || c.it.startTick === c.startTick) { setPend(null); return; }
      if (c.conflicts.some(function (x) { return x.severity === 'block'; })) { setMsg({ tone: 'crit', text: 'Not moved. ' + c.conflicts.filter(function (x) { return x.severity === 'block'; })[0].text }); setPend(null); return; }
      var undo = MC.catalog.inverse(world(), { type: 'campaign/setDates', payload: { id: c.it.id, startTick: c.startTick, endTick: c.endTick } }, { origin: 'user' });
      var r = dispatch('campaign/setDates', { id: c.it.id, startTick: c.startTick, endTick: c.endTick });
      setPend(null);
      if (!r.ok) { setMsg({ tone: 'crit', text: r.error }); return; }
      setMsg({ tone: 'good', text: c.it.name + ' now runs ' + range(T().dayOf(c.startTick), T().dayOf(c.endTick - 1)) + '.', undo: undo });
    }
    function onDown(e, it) {
      if (!it.movable || e.button > 0) return;
      var gw = gridRef.current ? gridRef.current.getBoundingClientRect().width : 0;
      var lab = parseFloat(getComputedStyle(gridRef.current).getPropertyValue('--pl-label')) || 150;
      dragRef.current = { id: it.id, x0: e.clientX, dayW: Math.max(12, (gw - lab) / SPAN), moved: false };
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch (x) { /* no capture */ }
    }
    function onMove(e) {
      var dr = dragRef.current; if (!dr) return;
      var dx = e.clientX - dr.x0;
      if (Math.abs(dx) > 4) dr.moved = true;
      if (dr.moved) setPend({ id: dr.id, delta: Math.round(dx / dr.dayW), mode: 'drag' });
    }
    function onUp(e) {
      var dr = dragRef.current; dragRef.current = null; if (!dr) return;
      try { e.currentTarget.releasePointerCapture(e.pointerId); } catch (x) { /* none */ }
      if (!dr.moved) return;
      var dx = e.clientX - dr.x0, delta = Math.round(dx / dr.dayW), it = cal.items.filter(function (x) { return x.id === dr.id; })[0];
      if (!it || !delta) { setPend(null); return; }
      commit({ it: it, startTick: it.startTick + delta * 24, endTick: it.endTick + delta * 24, conflicts: P.conflicts(world(), it.id, it.startTick + delta * 24, it.endTick + delta * 24) });
    }
    function onKey(e, it) {
      if (!it.movable) return;
      if (e.key === 'Escape' && pend) { e.preventDefault(); setPend(null); return; }
      if ((e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        if (!pend || pend.id !== it.id) { setPend({ id: it.id, delta: 0, mode: 'key' }); setMsg(null); } else commit(cur);
        return;
      }
      if (pend && pend.id === it.id && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        var step = e.shiftKey ? 7 : 1, dl = pend.delta + (e.key === 'ArrowLeft' ? -step : step);
        setPend({ id: it.id, delta: dl, mode: 'key' });
      }
    }
    var Sel = ui('Select'), TI = ui('TextInput'), Field = ui('Field');
    var hf = R().useState({ kind: 'blackout', label: '', from: T().ymd(today + 3), to: T().ymd(today + 3) }), form = hf[0], setForm = hf[1];
    var he = R().useState(null), herr = he[0], setHerr = he[1];
    function addHold() {
      var a = T().dayOfYmd(form.from), b = T().dayOfYmd(form.to || form.from);
      if (a === null || b === null) { setHerr('Pick the dates.'); return; }
      var r = dispatch('plan/addHold', { kind: form.kind, label: form.label, fromDay: a, toDay: b });
      if (!r.ok) { setHerr(r.error); return; }
      setHerr(null); setForm(Object.assign({}, form, { label: '' }));
    }
    var style = { gridTemplateColumns: 'var(--pl-label) repeat(' + SPAN + ', var(--pl-day))' };
    var months = [];
    days.forEach(function (dd, j) { var c = T().calendar(dd); if (j === 0 || c.d === 1) months.push({ j: j, label: T().MONTHS[c.m - 1] }); });
    return h`<section className="pl-section" aria-labelledby="pl-cal-h" id="pl-calendar">
      <div className="pl-sec-head"><h2 className="pl-h2" id="pl-cal-h">Calendar</h2>
        <div className="pl-actions">
          <${Btn} kind="ghost" size="sm" id="pl-cal-prev" onClick=${function () { setFrom(from - 14); }}>Earlier<//>
          <${Btn} kind="ghost" size="sm" id="pl-cal-today" onClick=${function () { setFrom(today - 7); }}>Today<//>
          <${Btn} kind="ghost" size="sm" id="pl-cal-next" onClick=${function () { setFrom(from + 14); }}>Later<//>
        </div></div>
      <p className="pl-muted">${dlabel(from)} to ${dlabel(to)}. Drag a campaign that has not started to move it, or focus it and press Enter, then the arrow keys (Shift for a week) and Enter again.</p>
      <div className="pl-cal-scroll k-scroll-x"><div className="pl-cal" ref=${gridRef} style=${style} role="group" aria-label="Plan calendar">
        <div className="pl-corner" style=${{ gridRow: 1 }}></div>
        ${days.map(function (dd, j) {
          var c = T().calendar(dd), wk = c.dow === 0 || c.dow === 6;
          var mm = months.filter(function (m) { return m.j === j; })[0];
          return h`<div key=${dd} className=${cx('pl-day num', dd === today && 'is-today', wk && 'is-wkend')} style=${{ gridColumn: j + 2, gridRow: 1 }} title=${T().dayLabel(dd)}>${mm ? h`<span className="pl-mon">${mm.label}</span>` : null}${c.d}</div>`;
        })}
        <div className="pl-rowlabel" style=${{ gridRow: rK + ' / span ' + nK }}>Key dates</div>
        ${klanes.map(function (x) {
          return h`<div key=${x.it.k.day + x.it.k.label} className=${cx('pl-key', 'is-' + x.it.k.kind)} style=${{ gridColumn: col(x.it.day) + ' / span 6', gridRow: rK + x.lane }} title=${x.it.k.label + ', ' + T().dayLabel(x.it.day)}><span className="pl-key-dot" aria-hidden="true"></span>${x.it.k.label}</div>`;
        })}
        <div className="pl-rowlabel" style=${{ gridRow: rH + ' / span ' + nH }}>Holds and blackouts</div>
        ${hlanes.map(function (x) {
          var hd = x.it.x, a = Math.max(from, hd.fromDay), b = Math.min(to, hd.toDay);
          return h`<div key=${hd.id} className=${cx('pl-hold', 'is-' + hd.kind)} style=${{ gridColumn: col(a) + ' / ' + (col(b) + 1), gridRow: rH + x.lane }} title=${hd.label + ', ' + range(hd.fromDay, hd.toDay) + (hd.kind === 'blackout' ? ', nothing sends' : ', agents ask first')}>${hd.label}</div>`;
        })}
        ${holds.filter(function (x) { return x.kind === 'blackout' && x.toDay >= from && x.fromDay <= to; }).map(function (hd) {
          return h`<div key=${'band' + hd.id} className="pl-band" aria-hidden="true" style=${{ gridColumn: col(Math.max(from, hd.fromDay)) + ' / ' + (col(Math.min(to, hd.toDay)) + 1), gridRow: rI + ' / span ' + (items.length + 1) }}></div>`;
        })}
        ${today >= from && today <= to ? h`<div className="pl-now" aria-hidden="true" style=${{ gridColumn: col(today), gridRow: '2 / span ' + (rI - 1 + items.length + 1) }}></div>` : null}
        ${items.map(function (it, k) {
          var row = rI + k, isP = pend && pend.id === it.id, dl = isP ? pend.delta : 0;
          var a = Math.max(from, it.startDay + dl), b = Math.min(to, it.endDay + dl);
          var vis = b >= a && it.endDay + dl >= from && it.startDay + dl <= to;
          var label = it.name + ', ' + it.status + ', ' + range(it.startDay + dl, it.endDay + dl) + (it.movable ? '. Press Enter to move.' : '. ' + it.lock + ', so it can’t be moved.');
          return h`<${R().Fragment} key=${it.id}>
            <div className="pl-rowline" aria-hidden="true" style=${{ gridRow: row }}></div>
            <div className="pl-rowlabel pl-itemlabel" style=${{ gridRow: row }}><button type="button" className="pl-link" onClick=${function () { MC.uiStore.setFocus('campaigns', { mode: 'detail', id: it.id, tab: 'overview' }); MC.nav.go('campaigns'); }}>${it.name}</button></div>
            ${vis ? h`<button type="button" id=${'pl-bar-' + it.id} className=${cx('pl-bar', 'is-' + it.status, it.movable && 'is-movable', isP && 'is-moving', isP && blocked && 'is-blocked')} aria-label=${label} title=${label}
              aria-pressed=${it.movable ? (isP ? 'true' : 'false') : null} style=${{ gridColumn: col(a) + ' / ' + (col(b) + 1), gridRow: row }}
              onPointerDown=${function (e) { onDown(e, it); }} onPointerMove=${onMove} onPointerUp=${onUp} onPointerCancel=${function () { dragRef.current = null; setPend(null); }}
              onKeyDown=${function (e) { onKey(e, it); }} onBlur=${function () { if (pend && pend.mode === 'key' && pend.id === it.id) setPend(null); }}>
              <span className="pl-bar-text">${b - a >= 4 ? it.status + ' · ' + range(it.startDay + dl, it.endDay + dl) : ''}</span></button>`
              : h`<span className="pl-off" style=${{ gridColumn: '2 / span ' + SPAN, gridRow: row }}>${it.endDay < from ? 'Ended ' + dlabel(it.endDay) : 'Starts ' + dlabel(it.startDay)}</span>`}
          <//>`;
        })}
        ${cal.programs.length ? h`<div className="pl-rowlabel pl-prog" style=${{ gridRow: rI + items.length }}>Always-on</div><div className="pl-prog-line" style=${{ gridColumn: '2 / span ' + SPAN, gridRow: rI + items.length }}>${cal.programs.map(function (x) { return x.name + (x.status === 'live' ? '' : ' (' + x.status + ')'); }).join(' · ')}</div>` : null}
      </div></div>
      <div className="pl-conf" aria-live="polite" id="pl-conflicts">
        ${cur && cur.startTick !== cur.it.startTick ? h`<div className="pl-conf-box"><p><strong>${cur.it.name}</strong> would run ${range(T().dayOf(cur.startTick), T().dayOf(cur.endTick - 1))}.</p>
          ${cur.conflicts.length ? h`<ul className="pl-list">${cur.conflicts.map(function (c, k) { return h`<li key=${k} className=${'is-' + c.severity}>${c.severity === 'block' ? 'Blocked: ' : ''}${c.text}</li>`; })}</ul>` : h`<p className="pl-good">No conflicts.</p>`}
          ${pend.mode === 'key' ? h`<div className="pl-actions"><${Btn} size="sm" kind="primary" disabled=${blocked} onClick=${function () { commit(cur); }}>Move it<//><${Btn} size="sm" kind="ghost" onClick=${function () { setPend(null); }}>Cancel<//></div>` : null}</div>`
          : (cur ? h`<p className="pl-muted">Use the arrow keys to choose new dates. Conflicts show here before you confirm.</p>` : null)}
        ${msg ? h`<p className=${cx('pl-msg', 'is-' + msg.tone)} role="status">${msg.text} ${msg.undo && msg.undo.length ? h`<button type="button" className="pl-link" id="pl-undo-move" onClick=${function () { var r = dispatch(msg.undo[0].type, msg.undo[0].payload); setMsg(r.ok ? { tone: 'good', text: 'Put back.' } : { tone: 'crit', text: r.error }); }}>Undo</button>` : null}</p>` : null}
      </div>
      <${ui('Details')} id="pl-holds" summary=${'Holds, blackouts and key dates' + (P.state(w).holds.length ? ' (' + P.state(w).holds.length + ')' : '')} open=${false}>
        <div className="pl-holdform">
          <${Field} id="pl-h-kind" label="Kind"><${Sel} id="pl-h-kind" value=${form.kind} options=${[{ value: 'blackout', label: 'Blackout: nothing sends' }, { value: 'hold', label: 'Hold: agents ask first' }, { value: 'key', label: 'Key date: plan around it' }]} onChange=${function (v) { setForm(Object.assign({}, form, { kind: v })); }} /><//>
          <${Field} id="pl-h-label" label="Name"><${TI} id="pl-h-label" value=${form.label} maxLength=${60} onChange=${function (v) { setForm(Object.assign({}, form, { label: v })); setHerr(null); }} /><//>
          <${Field} id="pl-h-from" label="First day"><${TI} id="pl-h-from" type="date" value=${form.from} onChange=${function (v) { setForm(Object.assign({}, form, { from: v, to: form.to < v ? v : form.to })); }} /><//>
          <${Field} id="pl-h-to" label="Last day"><${TI} id="pl-h-to" type="date" value=${form.to} onChange=${function (v) { setForm(Object.assign({}, form, { to: v })); }} /><//>
        </div>
        ${herr ? h`<p className="pl-msg is-crit" role="alert">${herr}</p>` : null}
        <div className="pl-actions"><${Btn} kind="secondary" size="sm" id="pl-h-add" onClick=${addHold}>Add to the plan<//></div>
        ${P.state(w).holds.length ? h`<ul className="pl-list pl-holdlist">${P.state(w).holds.map(function (hd) { return h`<li key=${hd.id}><span className=${'pl-kind is-' + hd.kind}>${{ blackout: 'Blackout', hold: 'Hold', key: 'Key date' }[hd.kind]}</span> ${hd.label}, ${range(hd.fromDay, hd.toDay)}
          <button type="button" className="pl-link" onClick=${function () { dispatch('plan/removeHold', { id: hd.id }); }}>Remove</button></li>`; })}</ul>` : null}
      <//>
    </section>`;
  }

  /* ---------------- Phase 6 lane M5: scenarios, budget by channel and month, pacing ---------------- */
  function scnRange(res) {
    var r = res.row;
    if (res.status === 'unknown') return r.state === 'upcoming' ? 'Not started' : 'Not enough data yet';
    if (r.state === 'done') return P_fmt(r, res.mid);
    return P_fmt(r, res.lo) + ' to ' + P_fmt(r, res.hi);
  }
  var SCN_WORD = { on: 'on target', maybe: 'could miss', miss: 'short of target', unknown: '' };
  function ScnEnvelope(p) {
    var vs = R().useState(p.value), v = vs[0], setV = vs[1], NI = ui('NumberInput');
    R().useEffect(function () { setV(p.value); }, [p.value]);
    return h`<${NI} id=${p.id} size="sm" value=${v} min=${0} step=${100} prefix="$" aria-label=${p.label}
      onChange=${function (x) { setV(x); }} onBlur=${function () { var n = Math.round(+v || 0); if (n !== Math.round(p.value)) p.onSave(n); }} />`;
  }
  function Scenarios(p) {
    var w = p.d.w, P = MC.plan, rows = p.d.rows, st = p.d.st, scs = st.scenarios;
    var es = R().useState(null), msg = es[0], setMsg = es[1];
    var active = rows.filter(function (r) { return r.state !== 'done'; });
    var cur = P.scenario(w, null, rows);
    function envNow() { var o = {}; rows.forEach(function (r) { o[r.id] = Math.round(r.envelope); }); return o; }
    function add(from) {
      var base = from ? { envelopes: Object.assign({}, from.envelopes), quarterBudget: from.quarterBudget } : { envelopes: envNow(), quarterBudget: p.d.pool.assumed ? null : p.d.pool.total };
      var n = scs.length + 1, name = from ? from.name + ' copy' : 'Scenario ' + String.fromCharCode(64 + n);
      var r = dispatch('plan/saveScenario', { name: name.slice(0, 40), envelopes: base.envelopes, quarterBudget: base.quarterBudget });
      setMsg(r.ok ? null : { tone: 'crit', text: r.error });
    }
    function use(s) {
      var r = dispatch('plan/applyScenario', { id: s.id });
      setMsg(r.ok ? { tone: 'good', text: '“' + s.name + '” is now the plan. Campaign budgets are unchanged: use the Planner’s suggestion or edit them to match.' } : { tone: 'crit', text: r.error });
    }
    var results = scs.map(function (s) { return { s: s, r: P.scenario(w, s, rows) }; });
    return h`<section className="pl-section" aria-labelledby="pl-scn-h" id="pl-scenarios">
      <div className="pl-sec-head"><h2 className="pl-h2" id="pl-scn-h">Scenarios</h2>
        <div className="pl-actions"><${Btn} kind=${scs.length ? 'secondary' : 'primary'} size="sm" id="pl-scn-new" disabled=${!active.length || scs.length >= 6} onClick=${function () { add(null); }}>Try another split<//></div></div>
      <p className="pl-sentence">${!active.length ? 'Scenarios appear once a goal is running.' : scs.length ? 'Change the budgets in a scenario to see how every goal’s range moves. Nothing changes in the plan until you use one.'
        : 'Copy the plan, change what each goal may spend, and see the forecast range for each goal side by side before you commit.'}</p>
      ${scs.length ? h`<div className="pl-scn-wrap k-scroll-x"><table className="pl-table pl-scn" id="pl-scn-table"><caption className="k-sr">Budget and forecast range for each goal, current plan and scenarios</caption>
        <thead><tr><th scope="col">Goal</th>
          <th scope="col" className="num"><span className="pl-scn-name">Current plan</span></th>
          ${results.map(function (x) {
            return h`<th scope="col" className="num" key=${x.s.id}><span className="pl-scn-name">${x.s.name}<span className="pl-scn-tools">
              <button type="button" className="pl-link" onClick=${function () { use(x.s); }} id=${'pl-scn-use-' + x.s.id}>Use this plan</button>
              <button type="button" className="pl-link" onClick=${function () { add(x.s); }} disabled=${scs.length >= 6}>Duplicate</button>
              <button type="button" className="pl-link" onClick=${function () { dispatch('plan/removeScenario', { id: x.s.id }); }}>Remove</button></span></span></th>`;
          })}</tr></thead>
        <tbody>${active.map(function (r) {
          var c0 = cur.results.filter(function (z) { return z.id === r.id; })[0];
          return h`<tr key=${r.id}><th scope="row">${r.short}<span className="pl-scn-sub">Target ${P_fmt(r, r.target)} ${r.unit}</span></th>
            <td className="num">${money(c0.envelope, true)}<span className="pl-scn-sub"><span className=${'is-' + c0.status}>${scnRange(c0)}${SCN_WORD[c0.status] ? ', ' + SCN_WORD[c0.status] : ''}</span></span></td>
            ${results.map(function (x) {
              var z = x.r.results.filter(function (q) { return q.id === r.id; })[0];
              return h`<td className="num" key=${x.s.id}><${ScnEnvelope} id=${'pl-scn-' + x.s.id + '-' + r.id} label=${x.s.name + ': budget for ' + r.short} value=${z.envelope} onSave=${function (n) { var rr = dispatch('plan/setScenarioEnvelope', { id: x.s.id, rowId: r.id, amount: n }); if (!rr.ok) setMsg({ tone: 'crit', text: rr.error }); }} />
                <span className="pl-scn-sub"><span className=${'is-' + z.status}>${scnRange(z)}${SCN_WORD[z.status] ? ', ' + SCN_WORD[z.status] : ''}</span></span></td>`;
            })}</tr>`;
        })}</tbody>
        <tfoot><tr><th scope="row">Assigned</th><td className="num">${money(cur.allocated, true)}</td>${results.map(function (x) { return h`<td className="num" key=${x.s.id}>${money(x.r.allocated, true)}${x.r.free !== null ? h`<span className="pl-scn-sub">${x.r.free < 0 ? money(-x.r.free, true) + ' over the quarter budget' : money(x.r.free, true) + ' left'}</span>` : null}</td>`; })}</tr>
        <tr><th scope="row">Goals on target</th><td className="num">${cur.hit} of ${active.length}</td>${results.map(function (x) { return h`<td className="num" key=${x.s.id}>${x.r.hit} of ${active.length}</td>`; })}</tr></tfoot>
        </table></div>
        ${results.length ? h`<p className="pl-muted" id="pl-scn-sum">${results.map(function (x) { return P.compareText(cur, x.r, 'the current plan', x.s.name); }).join(' ')}</p>` : null}
        <${ui('Details')} id="pl-scn-how" summary="How the ranges are worked out" open=${false}><p className="pl-muted">Results grow more slowly than spend, so a goal’s forecast moves with its budget to the power of ${MC.plan.ELASTICITY}, starting from the forecast for what its campaigns hold today. “On target” means even the low end of the range reaches the target. A goal with no results yet shows “Not enough data yet” instead of a guess.</p><//>` : null}
      ${msg ? h`<p className=${cx('pl-msg', 'is-' + msg.tone)} role="status">${msg.text}</p>` : null}
    </section>`;
  }

  function cellWord(c) {
    if (c.future) return 'Planned';
    if (c.pacing === null) return c.past ? 'Finished' : 'Too early to read';
    var pct = Math.round(c.pacing * 100);
    return pct + '% of plan so far';
  }
  function BudgetGrid(p) {
    var w = p.d.w, P = MC.plan, grid = P.grid(w), rules = grid.rules, read = P.pacingRead(w, grid);
    var ds = R().useState(null), done = ds[0], setDone = ds[1], es = R().useState(null), err = es[0], setErr = es[1];
    var rs = R().useState({ over: rules.over, under: rules.under }), rv = rs[0], setRv = rs[1], NI = ui('NumberInput'), Field = ui('Field');
    var alertKey = {};
    read.alerts.forEach(function (a) { alertKey[a.channel + '|' + a.cell.fromDay] = a.kind; });
    function apply(pr) {
      var w2 = world(), undo = [], bad = null;
      pr.actions.forEach(function (a) { MC.catalog.inverse(w2, a, { origin: 'user' }).forEach(function (x) { undo.unshift(x); }); });
      MC.store.batch(function () {
        pr.actions.forEach(function (a) { if (bad) return; var r = dispatch(a.type, a.payload); if (!r.ok) bad = r.error; });
        if (bad) undo.forEach(function (a) { dispatch(a.type, a.payload); });
      });
      if (bad) { setErr(bad); return; }
      setErr(null); setDone({ headline: pr.headline, undo: undo });
    }
    function undoIt() {
      var bad = null;
      MC.store.batch(function () { done.undo.forEach(function (a) { var r = dispatch(a.type, a.payload); if (!r.ok && !bad) bad = r.error; }); });
      if (bad) setErr(bad); else setDone({ undone: true });
    }
    var any = grid.channels.length > 0, pr = read.proposal;
    return h`<section className="pl-section" aria-labelledby="pl-grid-h" id="pl-budget-grid">
      <div className="pl-sec-head"><h2 className="pl-h2" id="pl-grid-h">Budget by channel and month</h2></div>
      <p className="pl-sentence">${!any ? 'No campaign holds budget in ' + grid.quarter.label + ' yet.' : read.alerts.length ? read.alerts.length + (read.alerts.length === 1 ? ' channel is' : ' channels are') + ' off pace this month.' : 'Every channel is within its pacing limits this month.'}</p>
      ${any ? h`<div className="k-scroll-x"><table className="pl-table pl-grid" id="pl-grid-table"><caption className="k-sr">Spent against planned budget by channel and month, with pacing and projected end of month</caption>
        <thead><tr><th scope="col">Channel</th>${grid.quarter.months.map(function (m) { return h`<th scope="col" className="num" key=${m.label}>${m.name || m.label}</th>`; })}</tr></thead>
        <tbody>${grid.channels.map(function (ch) {
          return h`<tr key=${ch}><th scope="row">${MC.CH.LABEL[ch]}</th>${grid.cells[ch].map(function (c) {
            var k = alertKey[ch + '|' + c.fromDay];
            return h`<td key=${c.fromDay} className=${cx('num', c.cur && 'is-cur', k && 'is-' + k)}>
              <span className="pl-cell-main">${c.future ? money(c.planned, true) + ' planned' : money(c.actual, true) + ' of ' + money(c.planned, true)}</span>
              <span className="pl-cell-sub">${cellWord(c)}</span>
              ${c.cur ? h`<span className="pl-cell-sub">Heading for ${money(c.projected, true)}</span>` : null}
              ${k ? h`<span className="pl-cell-sub pl-cell-flag">${k === 'over' ? 'Spending too fast' : 'Spending too slowly'}</span>` : null}</td>`;
          })}</tr>`;
        })}</tbody></table></div>` : null}
      ${read.lines.length ? h`<div className="pl-card" id="pl-pacing"><p className="pl-eyebrow">Pacing, explained by Planner</p>
        ${read.lines.map(function (l, i) { return h`<p className="pl-sentence" key=${i}>${l}</p>`; })}
        ${pr && !done ? h`<h3 className="pl-h3">${pr.headline}</h3><p className="pl-sentence">${pr.why}</p>
          <div className="k-scroll-x"><table className="pl-table pl-diff" aria-label="What would change"><thead><tr><th scope="col">Campaign</th><th scope="col">Channel</th><th scope="col" className="num">Budget now</th><th scope="col" className="num">After</th></tr></thead>
          <tbody>${pr.diff.map(function (d) { return h`<tr key=${d.campaignId + d.channel}><th scope="row">${d.campaign}</th><td>${MC.CH.LABEL[d.channel]}</td><td className="num">${money(d.before)}</td><td className="num">${money(d.after)} <span className="pl-muted">(${d.after > d.before ? '+' : '-'}${money(Math.abs(d.after - d.before))})</span></td></tr>`; })}</tbody></table></div>
          <div className="pl-actions"><${Btn} kind="primary" id="pl-pace-apply" onClick=${function () { apply(pr); }}>Apply this move<//></div>` : null}
        ${done ? h`<p className="pl-msg is-good" role="status">${done.undone ? 'Put back. The budgets are as they were.' : 'Done: ' + done.headline + '. '}${done.undone ? null : h`<button type="button" className="pl-link" id="pl-pace-undo" onClick=${undoIt}>Undo</button>`}</p>` : null}
        ${err ? h`<p className="pl-msg is-crit" role="alert">${err}</p>` : null}</div>` : null}
      <${ui('Details')} id="pl-alert-rules" summary=${'Alert rules (above ' + rules.over + '% or below ' + rules.under + '% of plan)'} open=${false}>
        <p className="pl-muted">A channel raises an alert when its spend so far this month is past either limit, once at least $100 was due. Planner then explains why and may propose a move.</p>
        <div className="pl-rules">
          <${Field} id="pl-rule-over" label="Alert above, % of plan"><${NI} id="pl-rule-over" value=${rv.over} min=${101} max=${300} step=${5} suffix="%" onChange=${function (x) { setRv(Object.assign({}, rv, { over: x })); }} /><//>
          <${Field} id="pl-rule-under" label="Alert below, % of plan"><${NI} id="pl-rule-under" value=${rv.under} min=${10} max=${99} step=${5} suffix="%" onChange=${function (x) { setRv(Object.assign({}, rv, { under: x })); }} /><//>
          <${Btn} kind="secondary" size="sm" id="pl-rule-save" onClick=${function () { var r = dispatch('plan/setAlertRules', { over: Math.round(+rv.over), under: Math.round(+rv.under) }); setErr(r.ok ? null : r.error); }}>Save rules<//>
        </div>
        <p className="pl-muted">${P.state(w).alerts.over}% and ${P.state(w).alerts.under}% are saved.</p>
      <//>
    </section>`;
  }

  /* ---------------- executive view ---------------- */
  function Executive(p) {
    var w = p.d.w, P = MC.plan, mon = P.monthly(w), BC = MC.charts && MC.charts.BarChart;
    var data = [];
    mon.forEach(function (m, i) {
      data.push({ key: 'p' + i, label: m.label + ' plan', value: m.planned, color: 'chart-1' });
      if (m.actual !== null) data.push({ key: 'a' + i, label: m.label + ' spent', value: m.actual, color: 'chart-2' });
    });
    var rec = p.d.rows.map(function (r) { return { r: r, c: P.reconcile(w, r) }; }).filter(function (x) { return x.c; });
    return h`<section className="pl-section" aria-labelledby="pl-exec-h">
      <${ui('Details')} id="pl-exec" summary="Executive view: spend against plan, credited against incremental" open=${false}>
        <h2 className="pl-h2" id="pl-exec-h">Spend against plan by month</h2>
        <p className="pl-muted">Plan spreads each campaign’s budget evenly over its days. Spent is what has actually gone out. Later months have no spend yet.</p>
        ${BC ? h`<${BC} data=${data} orientation="v" format="moneyCompact" label="Spend against plan by month" categoryLabel="Month" valueLabel="Dollars" height=${220} />` : null}
        <h2 className="pl-h2 pl-gap">Credited and incremental, per goal</h2>
        <p className="pl-muted">${MC.metrics.DEFINITIONS.reconcile}</p>
        <div className="k-scroll-x"><table className="pl-table"><thead><tr><th scope="col">Goal</th><th scope="col" className="num">Credited</th><th scope="col" className="num">Incremental</th><th scope="col">Verdict</th></tr></thead>
        <tbody>${rec.map(function (x) {
          var c = x.c;
          return h`<tr key=${x.r.id}><th scope="row">${x.r.short}</th><td className="num">${money(c.credited, true)}</td>
            <td className="num">${c.ready ? money(c.incremental, true) + ' (' + money(c.incrementalLo, true) + ' to ' + money(c.incrementalHi, true) + ')' : 'not enough data'}</td><td>${c.verdict}</td></tr>`;
        })}</tbody></table></div>
      <//>
    </section>`;
  }

  /* ---------------- page ---------------- */
  function PlanView(props) {
    var ready = MC.hooks.useSelect(function (w) { return !!(w && w.campaigns && w.meta); });
    var tickS = R().useState(0), bump = tickS[1];
    if (!ready || !MC.plan) return h`<section className="v-plan"><header className="pl-head"><h1 id="page-title" tabIndex="-1" className="pl-h1">Plan</h1><p className="pl-sub">Loading…</p></header></section>`;
    return h`<${Inner} key="plan" bump=${bump} embedded=${!!(props && props.embedded)} />`;
  }
  function Inner(ip) {
    var emb = !!(ip && ip.embedded);   // P8-A: inside Goals (Budget and scenarios) the page already has its heading and New goal
    var d = usePlan(), rows = d.rows, pool = d.pool;
    var rs = R().useState(0), rev = rs[0], setRev = rs[1];
    var active = rows.filter(function (r) { return r.state !== 'done'; }), finished = rows.filter(function (r) { return r.state === 'done'; });
    var sub = !rows.length ? 'No goals or campaigns in ' + d.q.label + ' yet.'
      : d.q.label + ': ' + active.length + (active.length === 1 ? ' goal is' : ' goals are') + ' running on ' + money(rows.reduce(function (s, r) { return s + r.envelope; }, 0), true) + '.' +
        (pool.free !== null && pool.free > 0 ? ' ' + money(pool.free, true) + ' is not assigned.' : '') + (d.proposal ? ' The Planner has one suggestion.' : '');
    return h`<section className="v-plan">
      <header className="pl-head"><div>${emb ? null : h`<h1 id="page-title" tabIndex="-1" className="pl-h1">Plan</h1>`}<p className="pl-sub" id="pl-sub">${sub}</p></div>
        ${emb ? null : h`<${Btn} kind="secondary" id="pl-new-goal" icon="plus" onClick=${function () { MC.uiStore.set({ drawer: 'goal' }); }}>New goal<//>`}</header>
      <${Suggestion} proposal=${d.proposal} onChange=${function () { setRev(rev + 1); }} />
      <section className="pl-section" aria-labelledby="pl-q-h">
        <h2 className="pl-h2" id="pl-q-h">${d.q.label}</h2>
        <${QuarterBudget} pool=${pool} />
        ${rows.length ? h`<ol className="pl-goals">${active.map(function (r) { return h`<${GoalRow} key=${r.id} row=${r} />`; })}</ol>`
          : h`<p className="pl-muted">When you give the agents a goal, it shows up here with its budget.</p>`}
        ${finished.length ? h`<${ui('Details')} id="pl-finished" summary=${'Finished this quarter (' + finished.length + ')'} open=${false}><ol className="pl-goals">${finished.map(function (r) { return h`<${GoalRow} key=${r.id} row=${r} />`; })}</ol><//>` : null}
      </section>
      <${Scenarios} d=${d} />
      <${BudgetGrid} d=${d} />
      ${/* P8-A: the calendar is one, in Campaigns -> Calendar. Key dates, holds and goal deadlines are layers there. */ ''}
      <p className="pl-muted" id="pl-cal-link">Key dates, holds and goal deadlines are on the one calendar. <a href="#campaigns" onClick=${function (e) { e.preventDefault(); MC.nav.go('campaigns', { mode: 'calendar' }); }}>Open the calendar</a></p>
      <${Executive} d=${d} />
    </section>`;
  }

  MC.views.plan = PlanView;
})();
